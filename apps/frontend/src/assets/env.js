// Default runtime environment (overwritten by Nginx envsubst in Docker production)
(function (window) {
  window.__NEMBUS_ENV__ = window.__NEMBUS_ENV__ || {};
})(this);
