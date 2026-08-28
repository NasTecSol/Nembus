const isLocalDev = false;

export const environment = {
  production: true,
  localdev: isLocalDev,
  baseUrl: isLocalDev ? 'https://nembus.nashrms.com' : 'http://localhost:8080',
  pos: true,
};