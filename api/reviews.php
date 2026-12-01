<?php
declare(strict_types=1);

/**
 * Автоматическая подгрузка отзывов с Домклик и Авито на PHP-хостинге.
 * - Отдаёт актуальный JSON для блока отзывов на сайте.
 * - Автоматически обновляет data/reviews.json раз в 6 часов (без CORS-ограничений браузера).
 * - Если площадка временно недоступна или ограничивает запросы, сохраняет последний рабочий кэш.
 */

function syncReviewsFromPlatforms(string $reviewsFile, bool $force = false): array {
    $existing = file_exists($reviewsFile)
        ? (json_decode((string)file_get_contents($reviewsFile), true) ?: [])
        : [];

    $ttlSeconds = 6 * 3600;
    $lastUpdated = isset($existing['updatedAt']) ? strtotime((string)$existing['updatedAt']) : 0;
    if (!$force && $lastUpdated > 0 && (time() - $lastUpdated) < $ttlSeconds) {
        return ['data' => $existing, 'refreshed' => false];
    }

    $agentId = '17272184';
    $avitoHash = 'f4e15c75b1a8ec0bf5187af35655e05f';
    if (!empty($existing['agent']['domclickUrl']) && preg_match('#/agent/(\d+)#', (string)$existing['agent']['domclickUrl'], $m)) {
        $agentId = $m[1];
    }
    if (!empty($existing['agent']['avitoUrl']) && preg_match('#/brands/([a-zA-Z0-9]+)#', (string)$existing['agent']['avitoUrl'], $m)) {
        $avitoHash = $m[1];
    }

    $httpGetJson = static function (string $url): ?array {
        $ctx = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => 8,
                'header' => implode("\r\n", [
                    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    'Accept: application/json, text/plain, */*',
                    'Accept-Language: ru-RU,ru;q=0.9',
                ]),
            ],
        ]);
        $raw = @file_get_contents($url, false, $ctx);
        if ($raw === false) return null;
        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    };

    $freshDomclick = [];
    foreach ([
        "https://agencies-api.domclick.ru/api/v1/agents/{$agentId}/reviews?limit=20&offset=0",
        "https://agencies.domclick.ru/api/v1/agents/{$agentId}/reviews?limit=20&offset=0",
    ] as $dcUrl) {
        $json = $httpGetJson($dcUrl);
        $items = $json['result']['items'] ?? $json['items'] ?? $json['reviews'] ?? null;
        if (is_array($items) && count($items) > 0) {
            foreach ($items as $idx => $item) {
                $text = trim((string)($item['text'] ?? $item['comment'] ?? ''));
                if ($text === '') continue;
                $replyText = trim((string)($item['reply']['text'] ?? ''));
                $freshDomclick[] = [
                    'id' => 'domclick-' . ($item['id'] ?? $idx),
                    'source' => 'domclick',
                    'sourceLabel' => 'Домклик',
                    'author' => (string)($item['author_name'] ?? $item['author'] ?? 'Клиент СберБанка'),
                    'rating' => (int)($item['rating'] ?? 5),
                    'date' => (string)($item['created_at_formatted'] ?? $item['date'] ?? ''),
                    'dealInfo' => !empty($item['deal_date'])
                        ? 'Подтверждённая сделка от ' . $item['deal_date']
                        : 'Подтверждённая сделка СберБанка',
                    'text' => $text,
                    'reply' => $replyText !== '' ? [
                        'author' => (string)($existing['agent']['name'] ?? 'Евгения Васильева'),
                        'date' => (string)($item['reply']['date'] ?? ''),
                        'text' => $replyText,
                    ] : null,
                    'sourceUrl' => "https://agencies.domclick.ru/agent/{$agentId}/reviews",
                ];
            }
            break;
        }
    }

    $freshAvito = [];
    $avitoJson = $httpGetJson("https://www.avito.ru/web/1/user/ratings/reviews?userHash={$avitoHash}&limit=20&offset=0");
    $entries = $avitoJson['entries'] ?? null;
    if (is_array($entries) && count($entries) > 0) {
        foreach ($entries as $idx => $entry) {
            if (($entry['type'] ?? '') !== 'rating' || empty($entry['value']) || !is_array($entry['value'])) continue;
            $v = $entry['value'];
            $parts = [];
            foreach (($v['textSections'] ?? []) as $sec) {
                if (!empty($sec['text'])) $parts[] = (string)$sec['text'];
            }
            $text = trim(implode(' ', $parts));
            $itemTitle = (string)($v['itemTitle'] ?? '');
            if ($text === '') continue;
            if (!preg_match('/квартир|комнат|недвижим|риелтор|риэлтор|сделк|ипотек|дом|жк|новостро/ui', $text . ' ' . $itemTitle)) {
                continue;
            }
            $ansText = trim((string)($v['answer']['text'] ?? ''));
            $freshAvito[] = [
                'id' => 'avito-' . ($v['id'] ?? $idx),
                'source' => 'avito',
                'sourceLabel' => 'Авито',
                'author' => (string)($v['title'] ?? 'Клиент Авито'),
                'rating' => (int)($v['score'] ?? 5),
                'date' => (string)($v['rated'] ?? ''),
                'dealInfo' => $itemTitle !== '' ? trim((string)($v['stageTitle'] ?? 'Сделка') . ' · ' . $itemTitle) : 'Сделка на Авито',
                'text' => $text,
                'reply' => $ansText !== '' ? [
                    'author' => (string)($existing['agent']['name'] ?? 'Евгения Васильева'),
                    'date' => (string)($v['answer']['answered'] ?? ''),
                    'text' => $ansText,
                ] : null,
                'sourceUrl' => "https://www.avito.ru/brands/{$avitoHash}",
            ];
        }
    }

    $prevReviews = is_array($existing['reviews'] ?? null) ? $existing['reviews'] : [];
    $prevDomclick = array_values(array_filter($prevReviews, static fn($r) => ($r['source'] ?? '') === 'domclick'));
    $prevAvito = array_values(array_filter($prevReviews, static fn($r) => ($r['source'] ?? '') === 'avito'));

    $merged = array_merge(
        count($freshDomclick) > 0 ? $freshDomclick : $prevDomclick,
        count($freshAvito) > 0 ? $freshAvito : $prevAvito
    );

    $existing['updatedAt'] = gmdate('c');
    $existing['reviews'] = $merged;

    @file_put_contents(
        $reviewsFile,
        json_encode($existing, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n",
        LOCK_EX
    );

    return [
        'data' => $existing,
        'refreshed' => true,
        'domclickLive' => count($freshDomclick) > 0,
        'avitoLive' => count($freshAvito) > 0,
    ];
}

if (basename((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === basename(__FILE__)) {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: public, max-age=300');
    $reviewsFile = dirname(__DIR__) . '/data/reviews.json';
    $res = syncReviewsFromPlatforms($reviewsFile, false);
    echo json_encode($res['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}
