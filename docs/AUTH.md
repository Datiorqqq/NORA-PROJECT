# Авторизація Nora (#7)

## Готовий каркас

- `POST /auth/login` — створює одноразову серверну login transaction.
- `GET /auth/callback` — перевіряє browser-bound state, використовує його один раз, обмінює через погоджений provider, перевіряє персональний Moodle credential, створює нову сесію.
- `POST /auth/logout` — видаляє серверну сесію та login transaction, очищає cookies.
- `POST /api/session-check` — повертає тільки authenticated, після перевірки персонального credential.
- `requireStudentSession(request)` з `app/.server/session.ts` — єдина серверна межа для захищених loader/action. Повертає тільки серверному коду studentId, Moodle token і expiry. Ніколи не серіалізувати цей об'єкт у loader data, JSON чи логи.

Login/logout вимагають точний Origin з `NORA_PUBLIC_ORIGIN`; callback використовує state і окремий підписаний cookie. PKCE S256 та nonce передаються adapter-у. Усі auth responses мають private/no-store і no-referrer. Cookie містить випадковий opaque ID, не персональний токен.

## Що дописати студентам

1. #6: погодити з IT-відділом офіційний SSO/credential exchange, issuer, callback, scope, expiry і revocation.
2. #7: реалізувати `MoodleAuthProvider` у server-only модулі та підключити в `getProvider()`. Adapter перевіряє протокол (issuer/audience/signature/nonce/PKCE за застосовністю), повертає credential тільки після реальної перевірки identity і Moodle self ID; verify перевіряє чинність, дозволи і self ID при кожному захищеному запиті. Не використовувати глобальний MOODLE_TOKEN як сесію.
3. #8: connector приймає персональний credential від requireStudentSession; не приймає userid/token/URL з frontend. Захищені routes курсів і завдань додаються після узгодження connector contract. #30 використовує ту саму межу для DI. #11 підключає Dashboard. #12 виключає auth, session-check та персональні API з SW cache.
4. Перевірити два реальні акаунти, logout/revoke/expiry, cross-student isolation, відсутність credentials у браузері та логах.

До #6 login/callback відповідають 503; ніякого fake login чи shared test token. Існуючий публічний Moodle login UI не змінено. Тестові provider fixtures існують тільки в тестах.

## Межі цього каркаса

Сховище сесій і login transactions обмежене 512 записами кожне, TTL сесії максимум 60 хв, login transaction 5 хв; credential expiry може завершити сесію раніше. Це server-side in-memory store для поточного single-runtime PoC, не для multi-replica production. Restart invalidates sessions; до горизонтального масштабування потрібне погоджене спільне сховище. Logout відкликає локальну сесію; upstream logout/revoke залежать від підтвердженого протоколу. Не вважати fixture tests підтвердженням університетського SSO.
