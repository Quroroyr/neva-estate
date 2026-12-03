<?php
declare(strict_types=1);

/**
 * Единый бэкенд админки для любого обычного PHP-хостинга (Timeweb, Beget, Reg.ru и др.).
 * Поддерживает:
 *  - GET  ?action=status          — проверка авторизации и статуса конфигурации
 *  - POST ?action=login           — вход по паролю (JSON { password })
 *  - POST ?action=logout          — выход
 *  - GET  ?action=load            — контент сайта и очередь отзывов
 *  - POST ?action=save-site       — сохранение data/site.json
 *  - POST ?action=sync-reviews    — обновление очереди отзывов
 *  - POST ?action=moderate-review — публикация или скрытие одного отзыва
 *  - POST ?action=upload          — безопасная загрузка изображений (multipart/form-data, поле file)
 */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$ROOT = dirname(__DIR__);
$CONFIG_PATH = __DIR__ . '/config.php';
$SITE_FILE = $ROOT . '/data/site.json';
require_once __DIR__ . '/reviews.php';
$UPLOAD_DIR = $ROOT . '/assets/uploads';

function respond(int $code, array $payload): never {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$sessionSecure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
session_set_cookie_params([
    'lifetime' => 86400 * 7,
    'path' => '/',
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => $sessionSecure,
]);
session_start();

$config = file_exists($CONFIG_PATH) ? require $CONFIG_PATH : null;
$isConfigured = is_array($config) && (!empty($config['password_hash']) || !empty($config['password_plain']));

function isAuthenticated(): bool {
    return !empty($_SESSION['neva_admin_auth']) && $_SESSION['neva_admin_auth'] === true;
}

function requireAuth(bool $isConfigured): void {
    if (!$isConfigured) {
        respond(503, [
            'ok' => false,
            'error' => 'Создайте файл api/config.php на основе api/config.example.php и задайте пароль администратора.',
        ]);
    }
    if (!isAuthenticated()) {
        respond(401, ['ok' => false, 'error' => 'Требуется вход в админку.']);
    }
}

$action = $_GET['action'] ?? 'status';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($action === 'status') {
    respond(200, [
        'ok' => true,
        'backend' => 'php',
        'configured' => $isConfigured,
        'authenticated' => isAuthenticated(),
    ]);
}

if ($action === 'login' && $method === 'POST') {
    if (!$isConfigured) {
        respond(503, [
            'ok' => false,
            'error' => 'Админка ещё не настроена: скопируйте api/config.example.php в api/config.php и задайте пароль.',
        ]);
    }
    $body = json_decode((string)file_get_contents('php://input'), true);
    $password = is_array($body) ? (string)($body['password'] ?? '') : '';

    $valid = false;
    if (!empty($config['password_hash'])) {
        $valid = password_verify($password, (string)$config['password_hash']);
    } elseif (!empty($config['password_plain'])) {
        $valid = hash_equals((string)$config['password_plain'], $password);
    }

    if (!$valid) {
        usleep(350000);
        respond(401, ['ok' => false, 'error' => 'Неверный пароль.']);
    }

    session_regenerate_id(true);
    $_SESSION['neva_admin_auth'] = true;
    respond(200, ['ok' => true, 'authenticated' => true]);
}

if ($action === 'logout' && $method === 'POST') {
    $_SESSION = [];
    session_destroy();
    respond(200, ['ok' => true]);
}

if ($action === 'load') {
    requireAuth($isConfigured);
    $site = file_exists($SITE_FILE) ? json_decode((string)file_get_contents($SITE_FILE), true) : null;
    try {
        $panel = getReviewPanel();
    } catch (Throwable $e) {
        error_log($e->getMessage());
        try {
            $reviews = readPublishedReviews();
        } catch (Throwable $readError) {
            error_log($readError->getMessage());
            $reviews = ['reviews' => []];
        }
        $panel = reviewPanelResult($reviews, ['entries' => []]);
        $panel['moderationError'] = 'Очередь отзывов временно недоступна.';
    }
    $payload = array_merge(['ok' => true, 'site' => $site], $panel);
    if (!isset($panel['moderationError']) && function_exists('fastcgi_finish_request')) {
        session_write_close();
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        ignore_user_abort(true);
        fastcgi_finish_request();
        refreshReviewsInBackground();
        exit;
    }
    respond(200, $payload);
}

if ($action === 'save-site' && $method === 'POST') {
    requireAuth($isConfigured);
    $data = json_decode((string)file_get_contents('php://input'), true);
    if (!is_array($data) || !isset($data['profile']) || (!isset($data['offers']) && !isset($data['objects']))) {
        respond(400, ['ok' => false, 'error' => 'Некорректная структура site.json.']);
    }
    $data['updatedAt'] = gmdate('c');
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
    if (file_put_contents($SITE_FILE, $json, LOCK_EX) === false) {
        respond(500, ['ok' => false, 'error' => 'Не удалось записать data/site.json. Проверьте права на папку data/.']);
    }
    respond(200, ['ok' => true, 'updatedAt' => $data['updatedAt']]);
}

if ($action === 'sync-reviews' && $method === 'POST') {
    requireAuth($isConfigured);
    session_write_close();
    try {
        respond(200, array_merge(['ok' => true], syncReviewsFromPlatforms(true)));
    } catch (Throwable $e) {
        error_log($e->getMessage());
        respond(500, ['ok' => false, 'error' => 'Не удалось обновить очередь отзывов.']);
    }
}

if ($action === 'moderate-review' && $method === 'POST') {
    requireAuth($isConfigured);
    session_write_close();
    $body = json_decode((string)file_get_contents('php://input'), true);
    $id = $body['id'] ?? null;
    $decision = $body['decision'] ?? null;
    if (!is_string($id) || !in_array($decision, ['published', 'rejected'], true)) {
        respond(400, ['ok' => false, 'error' => 'Выберите отзыв и действие.']);
    }
    try {
        $panel = moderateReview($id, $decision);
        if ($panel === null) respond(404, ['ok' => false, 'error' => 'Отзыв не найден.']);
        respond(200, array_merge(['ok' => true], $panel));
    } catch (Throwable $e) {
        error_log($e->getMessage());
        respond(500, ['ok' => false, 'error' => 'Не удалось сохранить решение по отзыву.']);
    }
}

if ($action === 'upload' && $method === 'POST') {
    requireAuth($isConfigured);
    if (empty($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
        respond(400, ['ok' => false, 'error' => 'Файл не получен или повреждён при загрузке.']);
    }

    $maxBytes = (int)($config['max_upload_bytes'] ?? (10 * 1024 * 1024));
    if ($_FILES['file']['size'] > $maxBytes) {
        respond(400, ['ok' => false, 'error' => 'Файл слишком большой (максимум 10 МБ).']);
    }

    $tmpPath = $_FILES['file']['tmp_name'];
    $imgInfo = @getimagesize($tmpPath);
    if ($imgInfo === false) {
        respond(400, ['ok' => false, 'error' => 'Можно загружать только изображения (JPG, PNG, WebP).']);
    }

    $mimeToExt = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
    ];
    $mime = $imgInfo['mime'] ?? '';
    if (!isset($mimeToExt[$mime])) {
        respond(400, ['ok' => false, 'error' => 'Поддерживаются только JPG, PNG и WebP.']);
    }

    if (!is_dir($UPLOAD_DIR) && !mkdir($UPLOAD_DIR, 0755, true)) {
        respond(500, ['ok' => false, 'error' => 'Не удалось создать папку assets/uploads/.']);
    }

    $ext = $mimeToExt[$mime];
    $safeName = 'img-' . date('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.' . $ext;
    $destPath = $UPLOAD_DIR . '/' . $safeName;

    if (!move_uploaded_file($tmpPath, $destPath)) {
        respond(500, ['ok' => false, 'error' => 'Не удалось сохранить файл. Проверьте права на assets/uploads/.']);
    }

    respond(200, [
        'ok' => true,
        'path' => 'assets/uploads/' . $safeName,
        'width' => $imgInfo[0],
        'height' => $imgInfo[1],
    ]);
}

respond(404, ['ok' => false, 'error' => 'Неизвестное действие API.']);
