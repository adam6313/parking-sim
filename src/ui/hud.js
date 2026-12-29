import { settings, state } from '../state.js';

const $ = (selector) => document.querySelector(selector);
const nextPaint = () => new Promise((resolve) => setTimeout(resolve, 20));

export async function showLoading(text, percent) {
  $('#loading p').textContent = text;
  $('#loading i').style.width = `${percent}%`;
  await nextPaint();
}

export const hideLoading = () => $('#loading').remove();

export function showLoadError({ message }) {
  $('#loading p').textContent = `載入失敗：${message}`;
}

let messageTimer;

export function showMessage(text, { warning = false, duration = 1500 } = {}) {
  const message = $('#message');
  message.textContent = text;
  message.classList.toggle('warning', warning);
  message.classList.add('visible');
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => message.classList.remove('visible'), duration);
}

export function syncOptions() {
  document.querySelectorAll('[data-setting] button').forEach((button) => {
    const { setting } = button.parentElement.dataset;
    button.setAttribute('aria-pressed', button.dataset.value === settings[setting]);
  });
}

function syncToggle(selector, isActive, { on, off }) {
  $(selector).textContent = isActive ? on : off;
  $(selector).classList.toggle('active', isActive);
}

export const syncDemoButton = () =>
  syncToggle('#demo', state.demo !== null, { on: '我來開', off: '看示範' });
export const syncDoorButton = () =>
  syncToggle('#doors', state.areDoorsOpen, { on: '關車門', off: '開車門' });

export const syncSoundButton = () =>
  ($('#toggle-sound').textContent = state.isMuted ? '開聲音' : '關聲音');

export function syncHud() {
  document.body.classList.toggle('hud-hidden', state.hudHidden);
  $('#toggle-hud').textContent = state.hudHidden ? '顯示儀表' : '隱藏儀表';
}

export function showResult(title, rows) {
  const createCell = (text) => Object.assign(document.createElement('td'), { textContent: text });
  const createRow = (cells) => {
    const row = document.createElement('tr');
    row.append(...cells.map(createCell));
    return row;
  };
  $('#result h2').textContent = title;
  $('#result table').replaceChildren(...rows.map(createRow));
  $('#result').hidden = false;
}

export const hideResult = () => ($('#result').hidden = true);

export function updateDashboard({ gear, vehicle, nearest }) {
  const { speed, steering, gearChanges, hits, travelled } = vehicle;
  $('#wheel g').setAttribute('transform', `rotate(${-steering})`);
  $('#wheel').setAttribute('aria-valuenow', Math.round(steering));
  $('#gear').textContent = gear;
  $('#speed').textContent = (Math.abs(speed) * 3.6).toFixed(1);
  $('#gear-changes').textContent = gearChanges;
  $('#hits').textContent = hits;
  $('#help').hidden = travelled > 4;

  const isFar = nearest.distance > 3;
  $('#nearest').textContent = isFar ? '3 公尺以上' : `${Math.round(nearest.distance * 100)} 公分`;
  $('#nearest').classList.toggle('warning', nearest.distance < 0.25);
  $('#nearest-name').textContent = isFar ? '最近的東西' : nearest.name;
}
