FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json /app/
RUN npm ci --legacy-peer-deps
COPY . /app
RUN npm run build

FROM nginx:stable-alpine

RUN apk add --no-cache curl

COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
EXPOSE 443

CMD ["nginx", "-g", "daemon off;"]
