FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY public ./public
ENV PORT=8000
EXPOSE 8000
CMD ["node", "server.js"]
