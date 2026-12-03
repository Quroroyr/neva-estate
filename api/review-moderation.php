<?php
declare(strict_types=1);

const REVIEW_PRIVATE_DIR = __DIR__ . '/.review-moderation';
const REVIEW_PRIVATE_FILE = REVIEW_PRIVATE_DIR . '/state.php';
const REVIEW_PUBLIC_FILE = __DIR__ . '/../data/reviews.json';
const REVIEW_FILE_GUARD = "<?php http_response_code(404); exit; __halt_compiler();\n";

function withReviewLock(callable $operation): mixed {
    if (!is_dir(REVIEW_PRIVATE_DIR) && !@mkdir(REVIEW_PRIVATE_DIR, 0700, true) && !is_dir(REVIEW_PRIVATE_DIR)) {
        throw new RuntimeException('Не удалось создать папку модерации отзывов.');
    }
    $lock = REVIEW_PRIVATE_DIR . '/lock';
    for ($attempt = 0; !@mkdir($lock, 0700); $attempt++) {
        if ($attempt >= 120) throw new RuntimeException('Очередь отзывов занята или недоступна для записи.');
        usleep(25000);
    }

    try {
        return $operation();
    } finally {
        rmdir($lock);
    }
}

function reviewWriteJson(string $file, array $data, string $guard = ''): void {
    $filename = dirname($file) . '/' . bin2hex(random_bytes(16)) . ($guard !== '' ? '.php' : '.tmp');
    $content = $guard . json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";

    try {
        if (@file_put_contents($filename, $content) !== strlen($content)) {
            throw new RuntimeException('Не удалось записать данные отзывов.');
        }
        if ($guard !== '') @chmod($filename, 0600);
        if (!@rename($filename, $file)) throw new RuntimeException('Не удалось заменить файл отзывов.');
    } finally {
        if (is_file($filename)) @unlink($filename);
    }
}

function readPublishedReviews(): array {
    $raw = @file_get_contents(REVIEW_PUBLIC_FILE);
    $feed = $raw === false ? null : json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($feed['reviews'] ?? null)) throw new RuntimeException('Некорректный список опубликованных отзывов.');
    return $feed;
}

function readPrivateReviewState(): array {
    clearstatcache(true, REVIEW_PRIVATE_FILE);
    if (!file_exists(REVIEW_PRIVATE_FILE)) return ['entries' => [], 'attemptedAt' => null, 'syncedAt' => null];
    $raw = @file_get_contents(REVIEW_PRIVATE_FILE);
    if ($raw === false || !str_starts_with($raw, REVIEW_FILE_GUARD)) {
        throw new RuntimeException('Некорректный файл модерации отзывов.');
    }
    $state = json_decode(substr($raw, strlen(REVIEW_FILE_GUARD)), true, 512, JSON_THROW_ON_ERROR);
    if (!is_array($state['entries'] ?? null)) throw new RuntimeException('Некорректный список отзывов на модерации.');
    return $state;
}

function reviewPanelResult(array $reviews, array $state): array {
    $publishedIds = array_fill_keys(array_column($reviews['reviews'], 'id'), true);
    $privateEntries = array_filter($state['entries'], static fn($review) => !isset($publishedIds[$review['id']]));
    $publishedEntries = array_map(static fn($review) => array_merge($review, ['status' => 'published']), $reviews['reviews']);
    return ['reviews' => $reviews, 'moderation' => array_merge(array_values($privateEntries), $publishedEntries)];
}

function getReviewPanel(): array {
    return withReviewLock(static fn() => reviewPanelResult(readPublishedReviews(), readPrivateReviewState()));
}

function normalizeReviewText(string $text): string {
    return trim(preg_replace('/\s+/u', ' ', $text) ?? $text);
}

function fallbackReviewId(string $source, string $author, string $date, string $text): string {
    return $source . '-' . hash('sha256', implode("\n", array_map('normalizeReviewText', [$author, $date, $text])));
}

function queueNewReviews(array $panel, array $incoming): array {
    $knownIds = array_fill_keys(array_column($panel['moderation'], 'id'), true);
    $legacyKey = static fn($review) => implode("\n", array_map('normalizeReviewText', [$review['source'], $review['author'], $review['text']]));
    $legacy = array_filter($panel['moderation'], static fn($review) => preg_match('/^(?:domclick-\d{4}-\d{2}-\d{2}$|avito-realty-)/', $review['id']));
    $legacyKeys = array_fill_keys(array_map($legacyKey, $legacy), true);
    $new = [];
    foreach ($incoming as $review) {
        if (isset($knownIds[$review['id']]) || isset($legacyKeys[$legacyKey($review)])) continue;
        $new[] = array_merge($review, ['status' => 'pending']);
        $knownIds[$review['id']] = true;
    }
    return $new;
}

function refreshReviewQueue(callable $fetchReviews, bool $force = false): array {
    $reservation = withReviewLock(static function () use ($force): array {
        $reviews = readPublishedReviews();
        $state = readPrivateReviewState();
        $lastAttempt = strtotime($state['attemptedAt'] ?? '');
        $lastSuccess = strtotime($state['syncedAt'] ?? '');
        if (!$force && (time() - $lastAttempt < 600 || time() - $lastSuccess < 21600)) {
            return ['result' => reviewPanelResult($reviews, $state)];
        }
        $state['attemptedAt'] = gmdate('c');
        reviewWriteJson(REVIEW_PRIVATE_FILE, $state, REVIEW_FILE_GUARD);
        return ['reviews' => $reviews];
    });
    if (isset($reservation['result'])) return $reservation['result'];

    [$domclick, $avito] = $fetchReviews($reservation['reviews']);
    return withReviewLock(static function () use ($domclick, $avito): array {
        $reviews = readPublishedReviews();
        $state = readPrivateReviewState();
        $new = queueNewReviews(reviewPanelResult($reviews, $state), array_merge($domclick ?? [], $avito ?? []));
        $state['entries'] = array_merge($state['entries'], $new);
        if ($domclick !== null && $avito !== null) $state['syncedAt'] = gmdate('c');
        if ($domclick !== null || $avito !== null) reviewWriteJson(REVIEW_PRIVATE_FILE, $state, REVIEW_FILE_GUARD);

        return array_merge(reviewPanelResult($reviews, $state), [
            'domclickLive' => $domclick !== null,
            'avitoLive' => $avito !== null,
            'queued' => count($new),
        ]);
    });
}

function moderateReview(string $id, string $decision): ?array {
    return withReviewLock(static function () use ($id, $decision): ?array {
        $reviews = readPublishedReviews();
        $state = readPrivateReviewState();
        $panel = reviewPanelResult($reviews, $state);
        $matches = array_filter($panel['moderation'], static fn($review) => $review['id'] === $id);
        $review = reset($matches);
        if ($review === false) return null;
        $status = $review['status'];
        if ($status === $decision) return $panel;

        unset($review['status']);
        if ($decision === 'published') {
            array_unshift($reviews['reviews'], $review);
        } else {
            $entries = array_filter($state['entries'], static fn($entry) => $entry['id'] !== $id);
            $entries[] = array_merge($review, ['status' => 'rejected']);
            $state['entries'] = array_values($entries);
            reviewWriteJson(REVIEW_PRIVATE_FILE, $state, REVIEW_FILE_GUARD);
            if ($status === 'published') {
                $reviews['reviews'] = array_values(array_filter($reviews['reviews'], static fn($item) => $item['id'] !== $id));
            }
        }

        if ($decision === 'published' || $status === 'published') {
            $reviews['updatedAt'] = gmdate('c');
            reviewWriteJson(REVIEW_PUBLIC_FILE, $reviews);
        }
        return reviewPanelResult($reviews, $state);
    });
}
