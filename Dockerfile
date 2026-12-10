FROM node:22-alpine

WORKDIR /app

# Copy only clean source files (zero external npm dependencies needed)
COPY package.json server.mjs LICENSE README.md README_EN.md ./
COPY lib ./lib
COPY rules ./rules
COPY public ./public

RUN mkdir -p /app/data/cache /app/backups

ENV PORT=25599
ENV SUB_PANEL_PORT=25599
ENV SUB_PANEL_HOST=0.0.0.0
ENV ALLOW_LAN_ADMIN=1

EXPOSE 25599

VOLUME ["/app/data", "/app/backups"]

CMD ["node", "server.mjs"]
