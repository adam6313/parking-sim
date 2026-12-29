import routes from './routes.json' with { type: 'json' };

/** curvature 與 direction（1 前進、-1 倒車）屬於「開到這一點」的那段路 */
const toPoint = ([x, y, th, curvature, direction]) => ({ x, y, th, curvature, direction });

export const demoRoutes = routes.map((route) => ({ ...route, points: route.points.map(toPoint) }));

export const findRoute = ({ layout, mode, occupied }) =>
  demoRoutes.find((r) => r.layout === layout && r.mode === mode && r.occupied82 === occupied[82])
    .points;
