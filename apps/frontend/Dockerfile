FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --legacy-peer-deps
COPY . .
RUN npm run build:cloud

FROM nginx:alpine
ENV API_BASE_URL=https://nembus.nashrms.com
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist-cloud /usr/share/nginx/html
COPY nginx/40-nembus-env.sh /docker-entrypoint.d/40-nembus-env.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-nembus-env.sh && \
    chmod +x /docker-entrypoint.d/40-nembus-env.sh

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/assets/env.js | grep -q __NEMBUS_ENV__ || exit 1

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
