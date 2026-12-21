<?php
declare(strict_types=1);

namespace Mino;

use Imagick;
use InvalidArgumentException;
use RuntimeException;
use ZipArchive;
require_once __DIR__ . '/Remote.php';

function canvas(int $width, int $height): Imagick
{
    $image = new Imagick();
    $image->newImage($width, $height, 'transparent', 'png');
    return $image;
}

function numberLayer(string $pack, int $value, string $color): Imagick
{
    $n = intdiv($value + 50, 100);
    $text = $value < 1000 ? (string)$value : intdiv($n, 10) . ($n % 10 ? ',' . ($n % 10) : '') . 'k';
    $glyphs = [];
    $width = 7;
    foreach (str_split($text) as $char) {
        $glyph = new Imagick("$pack/$color-$char.png");
        $width += $glyph->getImageWidth() - 7;
        $glyphs[] = $glyph;
    }
    $label = canvas($width, 84);
    $x = 0;
    foreach ($glyphs as $glyph) {
        $label->compositeImage($glyph, Imagick::COMPOSITE_OVER, $x, intdiv(84 - $glyph->getImageHeight(), 2));
        $x += $glyph->getImageWidth() - 7;
    }
    if ($width > 196) {
        $label->resizeImage(196, 84, Imagick::FILTER_LANCZOS, 1);
    }
    return $label;
}

function portrait(string $pack, array $data, array $preset, array $spec): array
{
    $id = $spec['id'];
    $card = $data['catalog'][$id] ?? throw new InvalidArgumentException("Unknown minion: $id");
    if (isset($card['full']) && !isset($card['art'])) {
        $full = new Imagick($card['full']);
        $full->thumbnailImage(600, 700, true);
        $image = canvas(600, 700);
        $image->compositeImage($full, Imagick::COMPOSITE_OVER, intdiv(600-$full->getImageWidth(),2), intdiv(700-$full->getImageHeight(),2));
        $entry = array_intersect_key($card, array_flip(['cardWidth','cardHeight','cardAlt']));
        return [$image, $entry + ['label'=>$card['name']]];
    }
    $base = $preset[$id] ?? $card;
    $stats = $spec['stats'] ?? $base['stats'];
    $attack = $spec['attack'] ?? $stats[0];
    $health = $spec['health'] ?? $stats[1];
    $max = $spec['maxHealth'] ?? $base['maxHealth'] ?? $health;
    foreach ([$attack, $health, $max] as $n) {
        if (!is_int($n) || $n < 0 || $n > 9007199254740991 || $max < $health) {
            throw new InvalidArgumentException('Invalid attack, health or maxHealth');
        }
    }
    $allowed = array_fill_keys(array_merge(['gold', 'taunt'], $data['layers']), true);
    $flags = array_fill_keys($spec['effects'] ?? $base['effects'], true);
    if (array_diff_key($flags, $allowed)) {
        throw new InvalidArgumentException('Unknown effect');
    }
    foreach ($spec as $key => $value) {
        if (isset($allowed[$key])) {
            if (!is_bool($value)) {
                throw new InvalidArgumentException("$key must be boolean");
            }
            $flags[$key] = $value;
        } elseif (!isset($spec['baseStats']) && !in_array($key, ['id','attack','health','maxHealth','effects','stats'], true)) {
            throw new InvalidArgumentException("Unknown property: $key");
        }
    }
    if (count(array_intersect(array_keys(array_filter($flags)), ['death','trigger','poison'])) > 1) {
        throw new InvalidArgumentException('Choose one bottom icon');
    }
    $image = canvas(600, 700);
    foreach (array_merge(['taunt', $id], $data['layers']) as $name) {
        if ($name !== $id && empty($flags[$name])) continue;
        $gold = !empty($flags['gold']) && in_array($name, ['taunt', $id, 'legendary'], true);
        $file = $name . ($gold ? '-gold' : '') . '.png';
        $layer = $name === $id && isset($card['art']) ? framed($pack, $card['art'], $gold) : new Imagick("$pack/$file");
        $image->compositeImage($layer, Imagick::COMPOSITE_OVER, 0, 0);
    }
    foreach ([$attack, $health] as $i => $value) {
        $normal = $card['baseStats'][$i];
        $hit = $i === 1 && $value < ($spec['maxHealth'] ?? $base['maxHealth'] ?? $normal);
        $label = numberLayer($pack, $value, $hit ? 'hit' : ($value > $normal ? 'buff' : 'normal'));
        [$x, $y] = $data['centers'][$i];
        $image->compositeImage($label, Imagick::COMPOSITE_OVER, $x - intdiv($label->getImageWidth(), 2), $y - 42);
    }
    $entry = array_intersect_key($card, array_flip(['cardWidth','cardHeight','cardAlt']));
    $entry['label'] = $card['name'] . ", атака $attack, здоровье $health";
    return [$image, $entry];
}

function renderBoard(array $board): array
{
    $cache = $board['cache'] ?? dirname(__DIR__, 2) . '/build/cache';
    $pack = isset($board['cache']) && is_file("$cache/portable/manifest.json") ? "$cache/portable" : dirname(__DIR__, 2) . '/assets/portable';
    $data = json_decode(file_get_contents("$pack/manifest.json"), true, 512, JSON_THROW_ON_ERROR);
    $mode = $board['mode'] ?? 'battlegrounds';
    $title = $data['titles'][$mode] ?? throw new InvalidArgumentException('Unknown mode');
    $preset = array_column($data['boards'][$mode], null, 'id');
    $cards = $board['cards'] ?? $data['boards'][$mode];
    if (!is_array($cards) || !array_is_list($cards) || count($cards) < 1 || count($cards) > 7) {
        throw new InvalidArgumentException('Expected 1–7 minions');
    }
    lookup($pack, "$cache/remote", $data, $cards);
    $out = $board['out'] ?? 'dist';
    if (!is_dir($out) && !mkdir($out, 0777, true)) throw new RuntimeException('Cannot create output directory');
    $out = realpath($out);
    $wp = $board['wordpress'] ?? false;
    $row = canvas(600 + 526 * (count($cards) - 1), 700);
    $entries = $files = [];
    foreach ($cards as $i => $spec) {
        [$image, $entry] = portrait($pack, $data, $preset, $spec);
        $row->compositeImage($image, Imagick::COMPOSITE_OVER, $i * 526, 0);
        $full = file_get_contents($data['catalog'][$spec['id']]['full'] ?? "$pack/{$spec['id']}-card.png");
        if ($wp) {
            $entry['id'] = (string)$i;
            $files["assets/cards/$i-portrait.png"] = $image->getImageBlob();
            $files["assets/cards/$i.png"] = $full;
        } else {
            $entry['portrait'] = 'data:image/png;base64,' . base64_encode($image->getImageBlob());
            $entry['card'] = 'data:image/png;base64,' . base64_encode($full);
        }
        $entries[] = $entry;
    }
    $width = $row->getImageWidth();
    $row->trimImage(0);
    $offset = $row->getImagePage();
    $row->setImagePage(0, 0, 0, 0);
    $left = min(20, $offset['x']);
    $top = min(20, $offset['y']);
    $row->setImageBackgroundColor('transparent');
    $row->extentImage($left + min($width - $offset['x'], $row->getImageWidth() + 20),
        $top + min(700 - $offset['y'], $row->getImageHeight() + 20), -$left, -$top);
    $row->setImagePage(0, 0, 0, 0);
    $payload = json_encode($entries, JSON_THROW_ON_ERROR | JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($wp) {
        $slug = 'manacost-bg-board';
        $files["$slug.php"] = str_replace('Существа Полей сражений', $title, file_get_contents("$pack/plugin.php"));
        $files['assets/lineup-portrait.png'] = $row->getImageBlob();
        $files['assets/board-data.json'] = $payload;
        foreach (['board.js', 'board.css'] as $name) $files["assets/$name"] = file_get_contents("$pack/$name");
        $zip = new ZipArchive();
        $path = "$out/$slug.zip";
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) throw new RuntimeException('Cannot open ZIP');
        foreach ($files as $name => $bytes) {
            if (!$zip->addFromString("$slug/$name", $bytes)) throw new RuntimeException('Cannot write ZIP');
        }
        if (!$zip->close()) throw new RuntimeException('Cannot save ZIP');
        return ['zip' => $path];
    }
    $prefix = $mode === 'battlegrounds' && count($cards) === 7 ? 'battlegrounds-seven' : $mode;
    $png = "$out/$prefix-minions.png";
    $html = "$out/$mode-hover.html";
    $row->writeImage($png);
    $page = str_replace(['__TITLE__','__ASSETS__'], [$title, $payload], file_get_contents("$pack/index.html"));
    if (file_put_contents($html, $page) === false) throw new RuntimeException('Cannot write HTML');
    return compact('png', 'html');
}
