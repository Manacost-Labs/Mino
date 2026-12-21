# Mino в своём приложении

Сначала [подготовьте кэш](../README.md#start). У всех адаптеров общий [движок](../mino.mjs). Они запускают локальную команду `node`, передают ей JSON и ждут завершения. Добавьте Node.js 22+ в PATH процесса. Относительные пути `out` и `cache` отсчитываются от рабочей папки приложения. Для одновременных запросов выбирайте разные каталоги вывода.

Ниже один пример для каждого языка. Существо получает 8 атаки, щит и 5 здоровья из 9. Урон подсвечивается красным. Укажите свой путь к корню Mino вместо `/path/to/Mino`.

## PHP

[Адаптер](php/Mino.php) · [Пример с формулами](php/example.php)

Нужен PHP 8 с доступным `proc_open`. Для готового ZIP на сайте достаточно [плагина WordPress](../README.md#wordpress).

```php
require_once '/path/to/Mino/bindings/php/Mino.php';

$files = Mino\renderBoard([
    'mode' => 'standard',
    'cards' => [
        ['id' => 'CORE_ULD_723', 'attack' => 8, 'health' => 5, 'maxHealth' => 9, 'shield' => true],
    ],
]);
echo $files['png'];
```

## Python

[Адаптер](python/mino.py) · [Пример с формулами](python/example.py)

Добавьте `/path/to/Mino/bindings/python` в `PYTHONPATH`. Адаптер использует стандартную библиотеку Python 3. Для отдельной сборки без Node.js в проекте также есть [build.py](../build.py), который принимает полные записи карт.

```python
from mino import render_board

files = render_board([
    dict(id="CORE_ULD_723", attack=8, health=5, maxHealth=9, shield=True),
], mode="standard")
print(files["png"])
```

## C#

[Адаптер](csharp/Mino.cs) · [Пример с формулами](csharp/Program.cs)

Подключите `Mino.cs` к проекту. Пример использует .NET 10 SDK. Ключевое слово `out` в анонимном объекте пишется как `@out`.

```csharp
var files = await Mino.RenderBoardAsync("/path/to/Mino", new {
    mode = "standard",
    cards = new[] {
        new { id = "CORE_ULD_723", attack = 8, health = 5, maxHealth = 9, shield = true }
    }
});
System.Console.WriteLine(files.Png);
```

## Rust

[Адаптер](rust/src/lib.rs) · [Пример с формулами](rust/examples/board.rs)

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
            {"id":"CORE_ULD_723", "attack":8, "health":5, "maxHealth":9, "shield":true}
        ]
    }))?;
    println!("{}", files["png"]);
    Ok(())
}
```

## Go

[Адаптер](go/mino.go) · [Пример с формулами](go/cmd/example/main.go)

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
            {"id":"CORE_ULD_723", "attack":8, "health":5, "maxHealth":9, "shield":true},
        },
    })
    if err != nil { log.Fatal(err) }
    fmt.Println(files.PNG)
}
```

## Общие параметры

- `mode` выбирает [набор карт](../README.md#javascript). По умолчанию используется `battlegrounds`. Для другого ID передайте полную запись из [своего JSON](../README.md#lineup) с текущими числами в `stats` и слоями в `effects`.
- `cards` содержит от одного до семи существ. У короткой записи задавайте `attack`, `health`, `maxHealth` и [свойства](../README.md#effects) по имени. Значение `false` выключает выбранное свойство. Массив `effects` заменяет весь набор.
- `wordpress: true` возвращает путь `zip` вместо `png` и `html`. В Go используйте `WordPress` и `ZIP`, в C# — `wordpress` и `Zip`.
- В веб-приложении задавайте каталоги, адреса изображений и доступные карты на сервере. Передавайте из формы только проверенные значения характеристик и переключателей.
