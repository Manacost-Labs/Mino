<?php
require_once __DIR__ . '/Mino.php';

set_exception_handler(static function (Throwable $error): void {
    fwrite(STDERR, $error->getMessage() . PHP_EOL);
    exit(1);
});

$bonus = (int) ($argv[1] ?? 6);
$damage = (int) ($argv[2] ?? 2);
$max = 3 + $bonus;
$files = Mino\renderBoard([
    'mode' => 'standard',
    'out' => 'dist/php',
    'cards' => [
        ['id' => 'CORE_ULD_723', 'attack' => 1 + $bonus, 'health' => 1 + $bonus, 'shield' => true],
        ['id' => 'RLK_223', 'attack' => $max, 'health' => $max - $damage, 'maxHealth' => $max, 'gold' => true],
        ['id' => 'CORE_ULD_723', 'attack' => 1 + $bonus, 'health' => 1, 'reborn' => false],
    ],
]);
echo $files['png'], ' ', $files['html'], PHP_EOL;
