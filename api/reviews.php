<?php
declare(strict_types=1);

require_once __DIR__ . '/review-moderation.php';

function fetchPlatformReviews(array $existing): array {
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
                'timeout' => 4,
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

    $freshDomclick = null;
    foreach ([
        "https://agencies-api.domclick.ru/api/v1/agents/{$agentId}/reviews?limit=20&offset=0",
        "https://agencies.domclick.ru/api/v1/agents/{$agentId}/reviews?limit=20&offset=0",
    ] as $dcUrl) {
        $json = $httpGetJson($dcUrl);
        $items = $json['result']['items'] ?? $json['items'] ?? $json['reviews'] ?? null;
        if (is_array($items)) {
            $freshDomclick = [];
            foreach ($items as $item) {
                if (!is_array($item)) continue;
                $text = trim((string)($item['text'] ?? $item['comment'] ?? ''));
                if ($text === '') continue;
                $author = (string)($item['author_name'] ?? $item['author'] ?? 'Клиент СберБанка');
                $date = (string)($item['created_at_formatted'] ?? $item['date'] ?? '');
                $replyText = trim((string)($item['reply']['text'] ?? ''));
                $freshDomclick[] = [
                    'id' => !empty($item['id']) ? 'domclick-' . $item['id'] : fallbackReviewId('domclick', $author, $date, $text),
                    'source' => 'domclick',
                    'sourceLabel' => 'Домклик',
                    'author' => $author,
                    'rating' => (int)($item['rating'] ?? 5),
                    'date' => $date,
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

    $freshAvito = null;
    $avitoJson = $httpGetJson("https://www.avito.ru/web/1/user/ratings/reviews?userHash={$avitoHash}&limit=20&offset=0");
    $entries = $avitoJson['entries'] ?? null;
    if (is_array($entries)) {
        $freshAvito = [];
        foreach ($entries as $entry) {
            if (!is_array($entry)) continue;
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
            $author = (string)($v['title'] ?? 'Клиент Авито');
            $date = (string)($v['rated'] ?? '');
            $ansText = trim((string)($v['answer']['text'] ?? ''));
            $freshAvito[] = [
                'id' => !empty($v['id']) ? 'avito-' . $v['id'] : fallbackReviewId('avito', $author, $date, $text),
                'source' => 'avito',
                'sourceLabel' => 'Авито',
                'author' => $author,
                'rating' => (int)($v['score'] ?? 5),
                'date' => $date,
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

    return [$freshDomclick, $freshAvito];
}

function syncReviewsFromPlatforms(bool $force = false): array {
    return refreshReviewQueue('fetchPlatformReviews', $force);
}

function refreshReviewsInBackground(): void {
    try {
        syncReviewsFromPlatforms();
    } catch (Throwable $e) {
        error_log($e->getMessage());
    }
}

if (realpath((string)($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    try {
        echo json_encode(readPublishedReviews(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    } catch (Throwable $e) {
        error_log($e->getMessage());
        http_response_code(503);
        echo '{"ok":false}';
        exit;
    }

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
        ignore_user_abort(true);
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        refreshReviewsInBackground();
    }
}
