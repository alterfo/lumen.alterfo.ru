# lumen.alterfo.ru

Статический сайт проекта Lumen. Публикуется через GitHub Actions в GitHub Pages, без генератора и без внешних запросов в браузере.

## Структура

- `index.html` — главная: принцип, сцены, роли, железо, статус, вопросы.
- `spec/index.html` — техническая карта: целевой сценарий, параметры, границы MVP и проверенные числа.
- `demo/index.html` — браузерная MIDI-демка: четыре дорожки, сцены, секвенсор, виртуальные клавиши и шесть RTL-экранов.
- `art/index.html` — графический лист «Девятнадцать орбит»: 19 fixed-point траекторий, не RTL-кадр.
- `nur-2027/index.html` — заявка NUR 2027: «После тебя», хлопок → нота → луч, четыре дорожки лупера.
- `nur-2027/rider/index.html` — технический райдер: тракт, питание, площадка, монтаж и пусконаладка.
- `assets/css/site.css` — дизайн-система и адаптивная вёрстка.
- `assets/css/art.css` — оформление листа и анонса на главной.
- `assets/css/midi-demo.css` — стили страницы MIDI-демо.
- `assets/css/nur.css` — стили страниц NUR 2027.
- `assets/js/demo.js` — интерактивное поле на Canvas. Это модель, а не запись с устройства.
- `assets/js/midi-demo.js` — Web MIDI, четыре синтезатора, секвенсор, RTL-экраны и лучи.
- `assets/js/rtl-looks.js` — CPU-порт шести RTL-экранов: «Шёлк» и «Водоворот» из `internal/lookcore`, четыре полярных экрана из `tools/ritmpreview`; без WebGL и WebGPU.
- `assets/js/midi-demo-data.js` — 26 пресетов и 8 сцен из `build/presets.json` и `build/scenes.json`.
- `assets/js/site.js` — меню, постепенное появление блоков.
- `assets/fonts/` — Unbounded, Onest и JetBrains Mono с лицензиями OFL.
- `assets/img/art/orbits-01.png` — исходный лист 1636 × 750.
- `assets/img/nur-2027/` — широкий вид, сечение и план для проектора; PNG и SVG.
- `tools/og.html` — исходник картинки для Open Graph.
- `CNAME` — кастомный домен `lumen.alterfo.ru`.

## Локальный просмотр

```sh
npx http-server . -p 4173
```

Открой `http://127.0.0.1:4173/`.

## Правка фактов

Описание продукта и границы MVP сверяй с `docs/SOURCE_OF_TRUTH.ru.md` в основном проекте. Не добавляй обещания, которых там нет. Статус прототипа меняй вместе с датой проверки в спецификации.

## Публикация

Пуш в `main` запускает проверки HTML и ссылок в `.github/workflows/ci.yml`. После них GitHub Actions публикует сайт через GitHub Pages. Pull request проходит те же проверки без публикации. Правила валидатора лежат в `.htmlvalidate.json`.

В артефакт публикации входят только файлы сайта. `README.md`, `tools/` и служебные файлы репозитория остаются в репозитории.

HTTPS и сертификат обслуживает GitHub Pages; DNS-запись `lumen` указывает на `alterfo.github.io`.
