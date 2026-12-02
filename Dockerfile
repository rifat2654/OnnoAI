FROM node:22-bookworm-slim
WORKDIR /app
# Stage 9E: LibreOffice headless converter for the Office -> PDF tool
# (MPL-2.0). Writer/Calc/Impress nogui packages only — no GUI stack.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci
COPY . .
# eBook Converter: a Bengali-capable font (Hind Siliguri, SIL OFL) so
# LibreOffice shapes Bengali text correctly in generated PDFs — the
# base image ships no Bengali font, which garbled PDF text output.
RUN mkdir -p /usr/share/fonts/truetype/onno \
  && cp apps/api/assets/fonts/*.ttf /usr/share/fonts/truetype/onno/ \
  && fc-cache -f
RUN npm run build
ENV NODE_ENV=production
ENV DATABASE_PATH=/data/onno.db
EXPOSE 8080
CMD ["node", "apps/api/dist/index.js"]
