
FROM node:18.10.0

WORKDIR /app

COPY package*.json ./

RUN npm ci

COPY . . 

ENV PORT=3000

EXPOSE $PORT

CMD ["npm", "start"]
