FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json /app/
RUN npm ci --legacy-peer-deps
COPY . /app
RUN npm run build

FROM nginx:stable-alpine

RUN apk add --no-cache curl

# Rendered to /etc/nginx/conf.d/default.conf by the base image's
# /docker-entrypoint.d/20-envsubst-on-templates.sh before nginx starts, so
# operators can widen the CSP connect-src to a cross-origin API host without
# rebuilding the image. The default keeps the historical same-origin policy.
ENV PLEXICHAT_CONNECT_SRC="'self'"
COPY docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
EXPOSE 443

CMD ["nginx", "-g", "daemon off;"]
