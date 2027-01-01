export function launcherModel(apps) {
  return apps.filter(app => app?.id && app.name).map((app, index) => ({ id: app.id, label: app.name, row: Math.floor(index / 3), column: index % 3 }));
}
