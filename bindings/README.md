# Mino в своём приложении

Каждая библиотека сама собирает PNG, автономный HTML и архив WordPress. Запуск дочерних процессов и Node.js не требуются. Новые карты загружаются напрямую по HTTPS, встроенные доступны офлайн. В готовой странице JavaScript отвечает за появление полной карты при наведении.

1. Выберите библиотеку и установите только её зависимости. При запуске из клона Mino используются готовые файлы [assets/portable](../assets/portable). Подготовка ресурсов не требуется.
2. Если переносите библиотеку отдельно, скопируйте папку `portable` вместе с ней и передайте в `cache` путь **к родительской папке** каталога `portable`. В Go параметр называется `Cache`. Пути `out` и `cache` отсчитываются от рабочей папки приложения. Для одновременных запросов выбирайте разные каталоги вывода.
3. Для [новых карт](../README.md#lineup) просто передайте строковый ID, например `CS2_182`. Для загрузки дайте процессу доступ на запись в `build/cache/remote` или укажите свой каталог `cache`. В нём появится папка `remote`. Её можно перенести между языками и компьютерами.

Ниже один пример для каждого языка. Существо получает 8 атаки, щит и 5 здоровья из 9. Урон подсвечивается красным. Укажите свой путь к корню Mino вместо `/path/to/Mino`.

## PHP

[Библиотека](php/Mino.php) · [Пример с формулами](php/example.php)

Нужен PHP 8.1+ с Imagick и поддержкой WebP. Для новых карт включите cURL. Рядом с `Mino.php` оставьте `Remote.php`. Для создания архива установите расширение ZIP. Функция `proc_open` не используется. Для готового ZIP на сайте достаточно [плагина WordPress](../README.md#wordpress).

```php
require_once '/path/to/Mino/bindings/php/Mino.php';

$files = Mino\renderBoard([
    'mode' => 'standard',
    'cards' => [
        ['id' => 'CS2_182', 'attack' => 8, 'health' => 5, 'maxHealth' => 9, 'shield' => true],
    ],
]);
echo $files['png'];
```

## Python

[Библиотека](python/mino.py) · [Пример с формулами](python/example.py)

Оставьте `remote.py` рядом с `mino.py`. Добавьте `/path/to/Mino/bindings/python` в `PYTHONPATH`. Установите Pillow через `python3 -m pip install Pillow`. Для сборки из исходного кэша также есть [build.py](../build.py), который принимает полные записи карт.

```python
from mino import render_board

files = render_board([
    dict(id="CS2_182", attack=8, health=5, maxHealth=9, shield=True),
], mode="standard")
print(files["png"])
```

## C#

[Библиотека](csharp/Mino.cs) · [Пример с формулами](csharp/Program.cs)

Подключите `Mino.cs` и `Remote.cs` к проекту и перенесите ссылки на пакеты из [Example.csproj](csharp/Example.csproj). Пример использует .NET 10 SDK. Ключевое слово `out` в анонимном объекте пишется как `@out`.

```csharp
var files = await Mino.RenderBoardAsync("/path/to/Mino", new {
    mode = "standard",
    cards = new[] {
        new { id = "CS2_182", attack = 8, health = 5, maxHealth = 9, shield = true }
    }
});
System.Console.WriteLine(files.Png);
```

## Rust

[Библиотека](rust/src/lib.rs) · [Пример с формулами](rust/examples/board.rs)

В секцию `[dependencies]` вашего `Cargo.toml` добавьте две строки.

```toml
mino = { path = "/path/to/Mino/bindings/rust" }
serde_json = "1"
```

```rust
fn main() -> std::io::Result<()> {
    let files = mino::render_board("/path/to/Mino", serde_json::json!({
        "mode": "standard",
        "cards": [
            {"id":"CS2_182", "attack":8, "health":5, "maxHealth":9, "shield":true}
        ]
    }))?;
    println!("{}", files["png"]);
    Ok(())
}
```

## Go

[Библиотека](go/mino.go) · [Пример с формулами](go/cmd/example/main.go)

Для локальной разработки с Go 1.20+ добавьте в свой `go.mod` привязку к клону Mino.

```go
require github.com/Manacost-Labs/Mino/bindings/go v0.0.0
replace github.com/Manacost-Labs/Mino/bindings/go => /path/to/Mino/bindings/go
```

```go
package main

import (
    "fmt"
    "log"
    mino "github.com/Manacost-Labs/Mino/bindings/go"
)

func main() {
    files, err := mino.RenderBoard("/path/to/Mino", mino.Board{
        Mode: "standard",
        Cards: []mino.Card{
            {"id":"CS2_182", "attack":8, "health":5, "maxHealth":9, "shield":true},
        },
    })
    if err != nil { log.Fatal(err) }
    fmt.Println(files.PNG)
}
```

## Общие параметры

- `mode` выбирает [набор карт](../README.md#javascript). По умолчанию используется `battlegrounds`. Если ID отсутствует в режиме, он ищется в каталоге подготовленных карт. Отсутствующие карты автоматически загружаются из HearthstoneJSON. При передаче полной записи берутся её `stats` и `effects`, а изображение и базовые характеристики загружаются из каталога по ID.
- `cards` содержит от одного до семи существ. У короткой записи задавайте `attack`, `health`, `maxHealth` и [свойства](../README.md#effects) по имени. Значение `false` выключает выбранное свойство. Массив `effects` заменяет весь набор.
- `wordpress: true` возвращает путь `zip` вместо `png` и `html`. В Go используйте `WordPress` и `ZIP`, в C# — `wordpress` и `Zip`.
- В веб-приложении задавайте каталоги, адреса изображений и доступные карты на сервере. Передавайте из формы только проверенные значения характеристик и переключателей.

## Проверка без Node.js

Каждый пример принимает флаг `--json` для чтения задания со стандартного ввода. Пример для PHP из корня проекта соберёт архив с одним существом.

```sh
echo '{"mode":"standard","wordpress":true,"cards":[{"id":"CS2_182","attack":8,"health":5,"maxHealth":9,"shield":true}]}' | php bindings/php/example.php --json
```

Для Go при запуске с `go -C bindings/go` рабочей папкой станет `bindings/go`. Передавайте абсолютный путь `out`, если файлы нужны в другом каталоге.
