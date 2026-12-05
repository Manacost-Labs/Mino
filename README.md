# Build BG Frame

Семь существ Полей сражений Hearthstone с усиленными характеристиками в примере финального раунда. Сборка создаёт прозрачный PNG и отдельный HTML. В HTML полная карта появляется при наведении, фокусе с клавиатуры или касании.

## Сборка на JavaScript

Нужен Node.js 22 или новее. Для первой подготовки игровых файлов из установленного Hearthstone нужен [uv](https://docs.astral.sh/uv/) с Python 3.14. Компоновку существ и генерацию PNG и HTML выполняет Node.js.

```sh
npm ci
npm run assets:unity
npm run build
```

Команда `assets:unity` один раз извлекает из локальной установки `Belwe.ttf`, `wind1.png` и `wind-curl.obj` в папку `build/cache/client`. Если эти файлы уже есть, переходите сразу к `npm run build`. Для этого этапа достаточно Node.js и зависимостей из `npm ci`. Он сам загружает недостающие портреты, спрайты и полные карты. С заполненным кэшем сборка работает офлайн.

Для игры в другой папке укажите путь через `npm run assets:unity -- --game-dir "/путь/к/Hearthstone"`. Параметр `--cache` можно передать обеим командам, а `--out` меняет папку результатов.

```sh
npm run build -- --cache build/cache --out dist
```

## Сборка на Python

Этот вариант выполняет извлечение и компоновку в одном запуске. Проверено на macOS с Python 3.14 и установкой игры в `/Applications/Hearthstone`.

```sh
uv run --python 3.14 --with-requirements requirements.txt python build.py
```

## Результат

- `dist/battlegrounds-seven-minions.png` содержит семь существ в одном ряду на прозрачном фоне.
- `dist/battlegrounds-hover.html` содержит все изображения и анимацию. Его можно открыть локально в браузере.

## Как собираются существа

1. [cards.json](cards.json) задаёт порядок существ, атаку, здоровье, эффекты и ссылки на полные карты. У миниатюр демонстрационные характеристики, у полных карт базовые. Карта золотого Буйного элементаля огня на английском.
2. [scripts/assets.py](scripts/assets.py) сохраняет портреты и спрайты в кэш. Из локального клиента извлекает шрифт Belwe, текстуру `wind1` и сетку `WindCurl3_mesh`, которую использует эффект неистовства ветра.
3. [Модуль компоновки на JavaScript](scripts/compose.mjs) или [на Python](scripts/compose.py) получает маску портрета из прозрачной области рамки, подкладывает арт и добавляет соответствующие текстуры. Для неистовства ветра проецирует исходную сетку с текстурой в плоскость. Последними накладывает цифры атаки и здоровья.
4. [build.mjs](build.mjs) или [build.py](build.py) сохраняет ряд в PNG и встраивает миниатюры и полные карты в [HTML-шаблон](web/index.html). При наведении карта раскрывается от существа, а при смене цели карточки плавно перекрываются. Настройка уменьшения движения в системе отключает переходы.

## Источники

- Портреты из [HearthstoneJSON](https://hearthstonejson.com/docs/images.html).
- Рамки, щит и череп из [HearthSim Joust](https://github.com/HearthSim/Joust/tree/112f7c30956cdb625d37f6457812b2b09d5279ea/assets/images).
- Полные карты из [библиотеки Blizzard](https://hearthstone.blizzard.com/ru-ru/battlegrounds), [примечаний к обновлению 16.4](https://hearthstone.blizzard.com/ru-ru/news/23312587) и [Hearthstone Wiki](https://hearthstone.wiki.gg/wiki/Battlegrounds/Wildfire_Elemental_(golden)).

Игровые ресурсы, кэш и результаты сборки хранятся локально. Права на ресурсы Hearthstone принадлежат их правообладателям.
