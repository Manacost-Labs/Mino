<?php
declare(strict_types=1);

namespace Mino;

use Imagick;
use RuntimeException;
use InvalidArgumentException;

function cachedFile(string $file, string $url, bool $catalog = false): string
{
    if (is_file($file) && (!$catalog || filemtime($file) > time() - 86400)) return $file;
    if (!function_exists('curl_init')) throw new RuntimeException('Enable PHP cURL to download cards');
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 4, CURLOPT_TIMEOUT => 30, CURLOPT_FAILONERROR => true,
        CURLOPT_MAXFILESIZE => 33554432, CURLOPT_ENCODING => '']);
    $body = curl_exec($ch);
    if ($body === false) {
        if (is_file($file)) return $file;
        throw new RuntimeException("Cannot load $url: " . curl_error($ch));
    }
    if ($catalog) {
        if (!is_array(json_decode($body, true, 512, JSON_THROW_ON_ERROR))) throw new RuntimeException("Invalid catalog");
    } elseif (!getimagesizefromstring($body)) {
        throw new RuntimeException("Invalid image: $url");
    }
    $tmp = tempnam(dirname($file), 'mino-');
    if (file_put_contents($tmp, $body) !== strlen($body) || !rename($tmp, $file)) {
        throw new RuntimeException("Cannot cache $file");
    }
    return $file;
}

function lookup(string $pack, string $cache, array &$data, array $cards): void
{
    $missing = [];
    foreach ($cards as $spec) {
        $key = $spec['id'] ?? null;
        if (!is_string($key) || !preg_match('/^[a-zA-Z0-9_]{1,128}$/D', $key)) throw new InvalidArgumentException('Invalid card ID');
        if (!isset($data['catalog'][$key])) $missing[$key] = true;
    }
    if (!$missing) return;
    if (!is_dir($cache) && !mkdir($cache, 0777, true) && !is_dir($cache)) throw new RuntimeException("Cannot create $cache");
    $config = json_decode(file_get_contents("$pack/remote.json"), true, 512, JSON_THROW_ON_ERROR);
    $catalog = cachedFile("$cache/cards.json", $config['catalog'], true);
    $records = json_decode(file_get_contents($catalog), true, 512, JSON_THROW_ON_ERROR);
    $images = $config['images'];
    foreach ($records as $r) {
        $id = $r['id'];
        if (!isset($missing[$id])) continue;
        unset($missing[$id]);
        $gold = !empty($r['battlegroundsNormalDbfId']);
        $kind = ($r['set'] ?? '') === 'BATTLEGROUNDS' ? 'bgs' : 'render';
        $suffix = $gold ? '_triple' : '';
        $full = cachedFile("$cache/$id.png", "$images/$kind/latest/ruRU/512x/$id$suffix.png");
        [$w, $h] = getimagesize($full);
        $name = $r['name'] ?? $id;
        $card = ['id'=>$id, 'name'=>$name, 'cardAlt'=>$name, 'cardWidth'=>$w, 'cardHeight'=>$h, 'full'=>$full];
        if (($r['type'] ?? '') === 'MINION' && isset($r['attack'], $r['health'])) {
            $card['art'] = cachedFile("$cache/$id.webp", "$images/512x/$id.webp");
            $a = $r['attack'];
            $h = $r['health'];
            $card['stats'] = $card['baseStats'] = [$a, $h];
            $card['cardAlt'] = "$name. Базовые характеристики $a / $h.";
            $flags = $gold ? ['gold'] : [];
            if (!empty($r['elite']) || ($r['rarity'] ?? '') === 'LEGENDARY') $flags[] = 'legendary';
            foreach ($config['keywords'] as $tag => $flag) {
                if (!in_array($tag, $r['mechanics'] ?? [], true)) continue;
                $icons = ['death','trigger','poison'];
                if (in_array($flag, $icons, true) && array_intersect($icons, $flags)) continue;
                $flags[] = $flag;
            }
            $card['effects'] = array_values(array_unique($flags));
        }
        $data['catalog'][$id] = $card;
    }
    if ($missing) throw new InvalidArgumentException('Unknown card: ' . implode(', ', array_keys($missing)));
}

function framed(string $pack, string $path, bool $gold): Imagick
{
    $suffix = $gold ? '-gold' : '';
    $art = new Imagick($path);
    $scale = max(350 / $art->getImageWidth(), 470 / $art->getImageHeight());
    $art->resizeImage((int)ceil($scale*$art->getImageWidth()), (int)ceil($scale*$art->getImageHeight()), Imagick::FILTER_LANCZOS, 1);
    $art->cropImage(350, 470, (int)round(($art->getImageWidth()-350)*.5), (int)round(($art->getImageHeight()-470)*.46));
    $layer = canvas(600, 700);
    $layer->compositeImage($art, Imagick::COMPOSITE_OVER, 125, 90);
    $layer->compositeImage(new Imagick("$pack/mask$suffix.png"), Imagick::COMPOSITE_DSTIN, 0, 0);
    $layer->compositeImage(new Imagick("$pack/frame$suffix.png"), Imagick::COMPOSITE_OVER, 0, 0);
    return $layer;
}
