<div align="center">

# Mino

**Инструмент для создания иллюстраций игрового поля Hearthstone**

[Быстрый старт](#start) · [Примеры на 6 языках](#languages) · [JavaScript](#javascript) · [Свой состав](#lineup) · [Эффекты](#effects) · [WordPress](#wordpress) · [Проверка](#checks)

![Семь существ на поле в режиме «Поля сражений»](docs/battlegrounds-seven.webp)

</div>

Mino собирает от одного до семи существ в ряд для гайда, статьи или разбора матча. Задайте порядок карт, текущую атаку, здоровье и активные эффекты. На поле будут видны характеристики в момент боя, а при наведении откроется полная карта с базовыми значениями.

| Результат | Где использовать |
| --- | --- |
| **Прозрачный PNG** | Вставить в статью, презентацию или макет |
| **Автономный HTML** | Открыть локально и рассмотреть каждую карту мышью, клавишей Tab или касанием |
| **Плагин WordPress** | Вставить готовый ряд в публикацию одним шорткодом |

<a id="start"></a>
## Быстрый старт

**Node.js не обязателен.** PHP, Python, C#, Rust и Go рисуют карты и собирают архивы внутри своего процесса. Для JavaScript можно выбрать Bun или Node.js.

### 1. Подготовьте ресурсы один раз

Установите [uv](https://docs.astral.sh/uv/) на машине с Hearthstone. В примере указан стандартный путь macOS. В Windows передайте путь к папке с `Hearthstone_Data` и `Data`.

```sh
git clone https://github.com/Manacost-Labs/Mino.git
cd Mino
uv run --python 3.14 --with-requirements requirements.txt python prepare.py --game-dir "/Applications/Hearthstone"
```

[prepare.py](prepare.py) извлечёт ресурсы Unity и загрузит иллюстрации для пяти режимов. Для первого запуска нужен интернет. Если кэш уже заполнен, выполните ту же команду без `--game-dir`.

**На сервере** для PHP, Python, C#, Rust или Go достаточно кода выбранного языка, его библиотек и папки `build/cache/portable/`. Папку можно скопировать с машины подготовки. Для PHP, C#, Rust и Go на сервере не требуются ни Python, ни JavaScript. Для нового ID добавьте полные записи карт через `prepare.py --cards my-board.json` и обновите папку ресурсов. Извлечённые материалы в Git не входят.

### 2. Выберите среду

| Язык | Зависимости отрисовки |
| --- | --- |
| PHP | PHP 8.1+, Imagick и расширение ZIP для WordPress |
| Python | Python 3 и Pillow, установка через `python3 -m pip install Pillow` |
| C# | .NET 10 SDK, пакеты SkiaSharp указаны в проекте |
| Rust | Rust и Cargo, зависимости в Cargo.toml |
| Go | Go 1.20+, зависимости в go.mod |
| JavaScript | `bun install --ignore-scripts` или Node.js 22+ и `npm ci`. Использует исходный кэш `build/cache/` целиком. |

Для запуска [примера](#languages) достаточно одной строки из таблицы ниже. Сборка зависимостей при первом запуске может потребовать доступа к сети.

<details>
<summary><strong>Общая галерея из пяти режимов на JavaScript</strong></summary>

```sh
bun install --ignore-scripts
bun scripts/gallery.mjs
bun build.mjs --wordpress
```

Для Node.js используйте `npm ci`, `npm run build:all` и `npm run build:wordpress`. Откройте **`dist/index.html`** в браузере. Рядом с галереей лежат отдельные HTML и PNG для каждого ряда. Сервер не требуется.

</details>

<a id="languages"></a>
## Примеры на шести языках

У всех версий одинаковые имена свойств. Числа и эффекты рассчитываются на выбранном языке. При сравнении разных графических библиотек возможны небольшие различия в сглаживании и прозрачности.

Все команды запускаются из корня Mino. Первое число задаёт бонус, второе — урон. Уберите оба аргумента, чтобы получить пример с картинки ниже.

| Язык | Где менять карты | Запуск с бонусом 12 и уроном 4 |
| --- | --- | --- |
| JavaScript | [example.mjs](example.mjs) | `bun example.mjs 12 4` |
| PHP | [example.php](bindings/php/example.php) | `php bindings/php/example.php 12 4` |
| Python | [example.py](bindings/python/example.py) | `python3 bindings/python/example.py 12 4` |
| C# | [Program.cs](bindings/csharp/Program.cs) | `dotnet run --project bindings/csharp -- 12 4` |
| Rust | [board.rs](bindings/rust/examples/board.rs) | `cargo run --manifest-path bindings/rust/Cargo.toml --example board -- 12 4` |
| Go | [main.go](bindings/go/cmd/example/main.go) | `go -C bindings/go run ./cmd/example 12 4` |

В `dist/` появится каталог `example`, `php`, `python`, `csharp`, `rust` или `go`. В каждом лежат `standard-minions.png` и `standard-hover.html`. Тассариан после усиления и урона будет иметь 15 атаки и 11 здоровья из 15.

[Как подключить библиотеки к своему коду](bindings/README.md) · [Все эффекты](#effects)

<a id="javascript"></a>
## Управление картами из JavaScript

Откройте [example.mjs](example.mjs) и измените числа или свойства. Команда `bun example.mjs` или `npm run example` сохранит PNG и интерактивный HTML в `dist/example/`. Для другого результата можно передать два числа прямо при запуске. Например, `npm run example -- 12 4` прибавит 12 к характеристикам и нанесёт Тассариану 4 урона.

<div align="center">
<img src="docs/example.webp" width="600" alt="Мурмия 7/7 со щитом, золотой Тассариан 9/7 после урона и Мурмия 7/1 без перерождения">
</div>

```js
import { renderBoard } from "./mino.mjs";

const bonus = 6;
const maxHealth = 3 + bonus;
const damage = 2;

await renderBoard({
  mode: "standard",
  out: "dist/example",
  cards: [
    { id: "CORE_ULD_723", attack: 1 + bonus, health: 1 + bonus, shield: true },
    { id: "RLK_223", attack: 3 + bonus, health: maxHealth - damage, maxHealth, gold: true },
    { id: "CORE_ULD_723", attack: 1 + bonus, health: 1, reborn: false },
  ],
});
```

| Свойство | Что меняет |
| --- | --- |
| `attack`, `health` | Числа на поле. Можно передать целое число от нуля, переменную или результат вычисления. |
| `maxHealth` | Максимум здоровья после усилений. Если текущее здоровье ниже, цифра станет красной. |
| `shield: true`, `reborn: false` | Включают щит и снимают перерождение. Так работает любое имя из [списка эффектов](#effects). |
| `effects: ["wind", "taunt"]` | Заменяет весь набор эффектов. Пустой массив снимает все слои. Именованные переключатели применяются последними. |

По короткому `id` Mino ищет существо в составе выбранного режима из таблицы ниже. Пропущенные свойства берутся из этого примера, включая усиления. Повторы независимы. Всплывающая карта сохраняет базовые значения. Повторный вызов `renderBoard` обновляет файлы и возвращает пути `{ png, html }`. С параметром `wordpress: true` функция возвращает `{ zip }`.

<details>
<summary><strong>Как взять карту из своего JSON и показать её до и после урона</strong></summary>

Функция `minion` создаёт новую копию карты. В примере используется готовый файл из репозитория. Его можно заменить на [свой состав](#lineup).

```js
import { readFile } from "node:fs/promises";
import { minion, renderBoard } from "./mino.mjs";

const [card] = JSON.parse(await readFile("boards/standard.json", "utf8"));
const before = minion(card, { attack: 5, health: 8, maxHealth: 8, shield: true });
const after = minion(before, { health: 3, shield: false });

await renderBoard({ mode: "standard", cards: [before, after], out: "dist/damage" });
```

</details>

### Выбор режима

| Пример | Команда | Состав |
| --- | --- | --- |
| Поля сражений | `npm run build` | [Семь усиленных существ](cards.json) |
| Стандартный формат | `npm run build -- --mode standard` | [Мурмия, Тассариан и другие](boards/standard.json) |
| Вольный формат | `npm run build -- --mode wild` | [Сильвана, Король-лич и Рагнарос](boards/wild.json) |
| Арена | `npm run build -- --mode arena` | [Урон и усиление атаки](boards/arena.json) |
| Потасовка | `npm run build -- --mode brawl` | [Обычные и золотые легендарные существа](boards/brawl.json) |

**Стандартный формат**

![Пример стандартного формата с провокацией, перерождением и маскировкой](docs/standard.webp)

**Вольный формат**

![Пример вольного формата с легендарными драконами, ядом и неистовством ветра](docs/wild.webp)

Режим задаёт пример и подпись. Составы иллюстрируют механику и не проверяются на соответствие текущей ротации Арены или правилам еженедельной Потасовки.

<a id="lineup"></a>
## Свой состав

Создайте файл из ID коллекционных существ. Первый ID задаёт крайнее левое существо. Порядок и повторы сохраняются.

```sh
node scripts/cards.mjs EX1_016 EX1_170 ICC_314 > my-board.json
npm run build -- --mode wild --cards my-board.json --out dist/my-board
```

Откройте `dist/my-board/wild-hover.html` или возьмите `dist/my-board/wild-minions.png`. Для «Полей сражений» скопируйте [cards.json](cards.json) и передайте копию через `--cards`.

<details>
<summary><strong>Как задать характеристики и состояние существа</strong></summary>

Каждая запись в массиве описывает один портрет. Например, у Мурмии ниже 3 атаки, 2 здоровья из 4 и ещё не потраченное перерождение.

```json
[
  {
    "id": "CORE_ULD_723",
    "name": "Мурмия",
    "baseStats": [1, 1],
    "stats": [3, 2],
    "maxHealth": 4,
    "effects": ["reborn"],
    "text": "Перерождение",
    "image": "https://art.hearthstonejson.com/v1/render/latest/ruRU/512x/CORE_ULD_723.png"
  }
]
```

- `id` выбирает портрет, `image` указывает на полную карту PNG. Если золотая версия использует тот же арт, для сверки можно указать её отдельный `catalogId`.
- `baseStats` и `stats` содержат атаку и здоровье. Базовые значения белые, усиленные зелёные.
- Если здоровье ниже `maxHealth`, оно красное. По умолчанию максимум равен базовому здоровью.
- `effects` содержит только действующие эффекты. После срабатывания перерождения уберите `reborn` и обновите характеристики.
- `name` и `text` используются для доступных подписей.

Для автономного импорта коллекционных карт передайте `--catalog cards.collectible.json` перед ID. Параметры сборки `--cache` и `--out` меняют папки кэша и результатов.

</details>

<a id="effects"></a>
## Как устроены эффекты

<div align="center">

<img src="docs/reborn.webp" width="640" alt="Мурмия без эффекта, с перерождением, с перерождением и божественным щитом">

*Один портрет в трёх состояниях — без эффекта, с перерождением, с перерождением и щитом.*

</div>

**Перерождение** использует текстуры клиента `RebornMinionGlow`, `RebornMinionGlow_Underlay` и `cloudsWithMotes6`. Рисунок трещин берётся из первой текстуры. [Код сборки слоя](scripts/reborn.py) читает параметры материалов Unity и сохраняет один статический кадр в кэше. **Неистовство ветра** использует текстуру `wind1` и сетку `WindCurl3_mesh`.

| Слой | Значения в `effects` |
| --- | --- |
| Рамки и драконы | `gold`, `legendary`, `taunt` |
| Эффекты на портрете | `shield`, `reborn`, `wind`, `stealth`, `frozen`, `immune`, `silenced`, `untargetable` |
| Нижний значок | `death`, `trigger` или `poison` |

Нижние значки занимают одно место. Выбирайте один из них. [Настройки слоёв](sources.json) общие для Node.js и Python.

**Границы точности.** Mino показывает выбранный момент боя. Рамки и значки взяты из Joust. Компоновка, прозрачность и свечение рассчитаны для двумерного изображения. Анимации, освещение Unity и логика боя не воспроизводятся. Полные карты и баланс могут измениться после обновления игры.

<a id="wordpress"></a>
## WordPress

Без Node.js передайте `wordpress: true` в [библиотеку своего языка](bindings/README.md#общие-параметры). Для JavaScript с Bun используйте `bun build.mjs --wordpress --mode wild --cards my-board.json`. Вариант через npm приведён ниже.

```sh
npm run build:wordpress -- --mode wild --cards my-board.json
```

1. Загрузите `dist/manacost-bg-board.zip` через меню «Плагины → Добавить новый → Загрузить плагин».
2. Активируйте плагин и добавьте в статью блок «Шорткод».
3. Вставьте `[manacost_bg_board]`.

В архиве один состав. Установка нового архива заменит его во всех публикациях с этим шорткодом. Node.js и Python на сайте не нужны.

<a id="checks"></a>
## Проверка и разработка

После подготовки ресурсов запустите `python3 tests/bindings.py` с Pillow и всеми пятью средами. Тест собирает примеры, затем запускает их с пустым `PATH`. Он проверяет пять режимов, свои характеристики, содержимое HTML, PNG и ZIP для WordPress, а также обработку ошибок. Сравнение изображений учитывает небольшие различия сглаживания. Результаты записываются во временную папку.

Отдельные проверки JavaScript с Node.js

```sh
npm run build:all
npm run build:wordpress
npm test
node scripts/check.mjs
node tests/effects.mjs
```

`npm test` проверяет изменение свойств и повторную сборку. Скрипт `check.mjs` читает галерею и ZIP, сверяет порядок, размеры, прозрачность, цвета цифр и файлы плагина. Скрипт `effects.mjs` сравнивает 19 вариантов наложения слоёв. Обновить иллюстрации для README можно командой `npm run example && node scripts/previews.mjs`.

<details>
<summary><strong>Python, проверка каталога и браузерные тесты</strong></summary>

```sh
uv run --python 3.14 --with-requirements requirements.txt python build.py --mode standard
curl -fsSL https://api.hearthstonejson.com/v1/latest/ruRU/cards.json -o build/catalog.json
uv run python tests/catalog.py build/catalog.json
uv run --with playwright python tests/gallery.py
```

Python собирает отдельные PNG и HTML. Для теста галереи нужны собранный `dist/index.html` и Google Chrome. Тест открывает локальную страницу без сети, проверяет наведение, клавиатуру, смену карт и касания на мобильном размере экрана.

Проверка каталога сравнивает базовые характеристики и поддерживаемые механики. При изменении баланса она покажет ID карты, для которой нужно обновить пример. Для повторной загрузки изображений по прежним URL используйте новую папку `--cache` и подготовьте в ней ресурсы клиента.

</details>

---

**Источники** · [HearthstoneJSON](https://hearthstonejson.com/docs/images.html) · [Joust](https://github.com/prom3theu5/Joust/tree/ec56ce21c57d55002bfcb2a4ab46ab893b01468c/assets/images) · [Галерея Blizzard](https://hearthstone.blizzard.com/ru-ru/battlegrounds)

Mino — независимый инструмент Manacost Labs. Права на Hearthstone и игровые материалы принадлежат их правообладателям. Клиент игры, шрифт, извлечённые текстуры и готовые архивы остаются локально.
