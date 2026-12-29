/** 所有聲音都即時合成：馬達、輪胎、碰撞、刮擦，加上地下室的回音 */
import { settings, state } from './state.js';

const VOLUME = 0.75;
const ECHO_SECONDS = 1.7;
const SMOOTHING = 0.05;
const BETWEEN_BANGS = 0.12;
const CABIN_CUTOFF = 1100;
const OUTSIDE_CUTOFF = 18000;

let audio = null;
let lastBang = 0;

/** 瀏覽器要等使用者按了鍵或點了畫面才准發聲 */
export function startSound() {
  if (!audio) audio = createEngine();
  audio.context.resume();
}

export function toggleSound() {
  state.isMuted = !state.isMuted;
  if (audio) audio.master.gain.value = state.isMuted ? 0 : VOLUME;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio?.context.suspend();
  else audio?.context.resume();
});

function createNoise(context) {
  const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function createEcho(context) {
  const length = ECHO_SECONDS * context.sampleRate;
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (const channel of [0, 1]) {
    const samples = buffer.getChannelData(channel);
    let muffled = 0;
    for (let i = 0; i < length; i++) {
      const age = i / length;
      muffled += (Math.random() * 2 - 1 - muffled) * (0.7 - 0.55 * age);
      samples[i] = muffled * (1 - age) ** 3.2;
    }
  }
  return Object.assign(context.createConvolver(), { buffer });
}

function createEngine() {
  const context = new AudioContext();
  const master = gain(context, state.isMuted ? 0 : VOLUME);
  const limiter = context.createDynamicsCompressor();
  master.connect(limiter).connect(context.destination);
  const echo = createEcho(context);
  echo.connect(gain(context, 0.5)).connect(master);
  const outside = filter(context, 'lowpass', OUTSIDE_CUTOFF);
  outside.connect(master);
  outside.connect(echo);
  const noise = createNoise(context);

  const hiss = (...filters) => {
    const source = context.createBufferSource();
    Object.assign(source, { buffer: noise, loop: true });
    const level = gain(context, 0);
    [...filters, level, outside].reduce((from, to) => from.connect(to), source);
    source.start(0, Math.random());
    return level.gain;
  };
  const tone = (type, destination) => {
    const oscillator = Object.assign(context.createOscillator(), { type });
    const level = gain(context, 0);
    oscillator.connect(level).connect(destination);
    oscillator.start();
    return { pitch: oscillator.frequency, level: level.gain };
  };

  const rumble = filter(context, 'lowpass', 200);
  const squealPitch = filter(context, 'bandpass', 1150, 14);
  return {
    ...{ context, master, outside, noise },
    motor: [tone('sine', master), tone('triangle', master), tone('sine', master)],
    hum: hiss(filter(context, 'bandpass', 520, 5)),
    ...{ rumble: rumble.frequency, rolling: hiss(rumble) },
    ...{ squealPitch: squealPitch.frequency, squealing: hiss(squealPitch) },
    screech: tone('sawtooth', filter(context, 'bandpass', 1300, 6, outside)),
    scraping: hiss(filter(context, 'bandpass', 2300, 0.8)),
    grinding: hiss(filter(context, 'bandpass', 520, 1.2)),
  };
}

const gain = (context, value) => {
  const node = context.createGain();
  node.gain.value = value;
  return node;
};

function filter(context, type, frequency, q = 0.7, destination = null) {
  const node = Object.assign(context.createBiquadFilter(), { type });
  node.frequency.value = frequency;
  node.Q.value = q;
  if (destination) node.connect(destination);
  return node;
}

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

/** 每一格把車子的狀態變成聲音 */
export function updateSound(dt, vehicle) {
  if (!audio || !dt) return;
  const set = (parameter, value) =>
    parameter.setTargetAtTime(value, audio.context.currentTime, SMOOTHING);
  const speed = Math.abs(vehicle.speed);
  const isInside = settings.view === 'cabin';
  set(audio.outside.frequency, isInside ? CABIN_CUTOFF : OUTSIDE_CUTOFF);

  const whine = 70 + speed * 62;
  const effort = Math.abs(vehicle.drive);
  audio.motor.forEach(({ pitch, level }, i) => {
    set(pitch, whine * [1, 2.01, 5.3][i]);
    set(level, clamp(speed / 1.5) * [0.03, 0.012, 0.004][i] * (0.35 + 0.35 * effort));
  });
  set(audio.hum, clamp(speed * 3) * clamp(1.3 - speed / 9) * 0.05);
  set(audio.rumble, 130 + speed * 45);
  set(audio.rolling, clamp(speed / 11) * 0.5);

  const sliding = Math.max(...vehicle.chassis.wheels.map((wheel) => wheel.sliding));
  const squeal = clamp((sliding - 0.8) / 3.5) * clamp(speed / 1.5 + effort / 5);
  const wobble = 1 + 0.03 * Math.sin(audio.context.currentTime * 31);
  set(audio.squealPitch, (980 + 70 * Math.min(sliding, 6)) * wobble);
  set(audio.squealing, squeal * 1.6);
  set(audio.screech.pitch, (610 + 40 * Math.min(sliding, 6)) * wobble);
  set(audio.screech.level, squeal * 0.045);

  const rubbing = vehicle.contacts.reduce(
    (most, { slid, force }) => Math.max(most, clamp(slid / dt / 2) * clamp(force / 5000)),
    0,
  );
  set(audio.scraping, rubbing * 0.4);
  set(audio.grinding, rubbing * 0.7);

  for (const { closing, isDeeper } of vehicle.contacts) if (isDeeper) bang(closing / 9);
}

/** strength 0 到 1；太輕或離上一聲太近就不響 */
export function bang(strength) {
  if (!audio || strength < 0.03) return;
  const { context, outside, noise } = audio;
  const now = context.currentTime;
  if (now - lastBang < BETWEEN_BANGS) return;
  lastBang = now;
  const loudness = clamp(strength) ** 0.6;

  const thump = context.createOscillator();
  thump.frequency.setValueAtTime(105, now);
  thump.frequency.exponentialRampToValueAtTime(36, now + 0.22);
  fadeOut(thump, { at: now, loudness: loudness * 1.1, seconds: 0.35 });
  thump.start(now);
  thump.stop(now + 0.4);

  const crunches = Math.round(3 + 14 * loudness);
  for (let i = 0; i < crunches; i++) {
    const at = now + Math.random() ** 2 * (0.08 + 0.35 * loudness);
    burst(filter(context, 'bandpass', 300 + 2200 * Math.random(), 1.5), {
      ...{
        at,
        loudness: loudness * (0.4 + 0.6 * Math.random()),
        seconds: 0.02 + 0.09 * Math.random(),
      },
    });
  }
  if (strength > 0.45) shatterGlass(now + 0.03, loudness);

  function burst(tint, { at, loudness: level, seconds }) {
    const source = Object.assign(context.createBufferSource(), { buffer: noise });
    source.connect(tint);
    fadeOut(tint, { at, loudness: level, seconds });
    source.start(at, Math.random() * 1.5, seconds * 2);
  }

  function shatterGlass(from, level) {
    for (let i = 0; i < 26; i++) {
      const at = from + Math.random() ** 2 * 0.8;
      const ping = context.createOscillator();
      ping.frequency.value = 2600 + 5200 * Math.random();
      fadeOut(ping, {
        at,
        loudness: level * 0.07 * Math.random(),
        seconds: 0.03 + 0.12 * Math.random(),
      });
      ping.start(at);
      ping.stop(at + 0.3);
      burst(filter(context, 'highpass', 4500), { at, loudness: level * 0.12, seconds: 0.03 });
    }
  }

  function fadeOut(source, { at, loudness: level, seconds }) {
    const envelope = gain(context, 0);
    envelope.gain.setValueAtTime(Math.max(1e-4, level), at);
    envelope.gain.exponentialRampToValueAtTime(1e-4, at + seconds);
    source.connect(envelope).connect(outside);
  }
}
