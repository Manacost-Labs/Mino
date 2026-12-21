<?php
declare(strict_types=1);

namespace Mino;

function renderBoard(array $board): array
{
    $input = json_encode((object) $board, JSON_THROW_ON_ERROR);
    $process = proc_open(['node', dirname(__DIR__) . '/render.mjs'], [
        0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w'],
    ], $pipes);
    if (!is_resource($process)) {
        throw new \RuntimeException('Cannot start Node.js');
    }
    fwrite($pipes[0], $input);
    fclose($pipes[0]);
    $output = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    $error = stream_get_contents($pipes[2]);
    fclose($pipes[2]);
    if (proc_close($process) !== 0) {
        throw new \RuntimeException(trim($error));
    }
    return json_decode($output, true, 512, JSON_THROW_ON_ERROR);
}
