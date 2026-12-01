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

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
