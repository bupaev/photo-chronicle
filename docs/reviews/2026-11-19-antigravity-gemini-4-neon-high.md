## Краткий вердикт

- **Архитектура и дисциплина проекта — выше среднего для личного проекта.** Чёткое разделение на чистый `src/lib`, build-only `src/lib/build` и браузерный `src/scripts` с жёстким контролем границ через ESLint, drift-тесты (`tests/`), герметичный Playwright и no-JS baseline — сильный фундамент. Ломать его не нужно.
- **Ванильный TypeScript в Astro здесь оправдан.** Из `3 843` строк в `src/scripts/` примерно **58% (~2 230 строк)** — это императивная работа с браузерными API (жесты, зум, Leaflet, потоковый ZIP, видео, `view-transition`, `IntersectionObserver`), где UI-фреймворк почти ничего не сэкономит. Подключение фреймворка ради оставшихся ~1 000–1 500 строк даст чистую экономию порядка **250–450 строк**, но добавит гидратацию, второй ментальный слой и риск сломать bfcache/no-JS.
- **`@ui-sdk/web@0.1.0-beta.5` — главный архитектурный просчёт фронтенда.** Проект держит сырую бету ради всего **5 виджетов**, причём один только `ui-tooltip` (подгружается по `requestIdleCallback` на каждой десктопной странице) тянет **61 файл / 285.8 KB** неминифицированного JS (оценка после min+gzip: **~35–45 KB** — больше, чем весь собственный shell сайта). Вся пятёрка виджетов весит **124 файла / 554.3 KB** unminified (оценка **~65–85 KB min+gz**), а с `ui-command` и `ui-segmented-control` уже приходится бороться костылями через `Reflect.get(..., "api")` и `requestAnimationFrame`.
- **Разнобой в Settings не связан с `@ui-sdk/web` напрямую** (он headless). Причина — отсутствие токенов геометрии (`--radius-*`, `--control-height`, единой шкалы типографики контролов) в [tokens.scss](../../src/styles/tokens.scss), смешение 5 разных визуальных «словарей» в одном диалоге, злоупотребление сплошным `#ffd700` (вопреки собственному правилу из [ui-spec.md](../../docs/ui-spec.md#L11-L13)) и два конкретных CSS-бага (перезаписанный `font-size` у `SIGN OUT` и смещённый на 4 px ползунок тумблера).
- **Рекомендуемый курс:** остаться на Astro + ванильном TS, **выкинуть `@ui-sdk/web`** в пользу нативных `<dialog>`, `popover="manual"`, `<input type="radio">` и маленького собственного контроллера списка для палитры (~300–350 строк суммарно), ввести компактную систему токенов для контролов и унифицировать Settings в один `<dialog>`.

---

## Архитектура и структура папок

### Масштаб кодовой базы (измерено по `src/`)

| Слой | Файлов | Строк (без тестов) | Назначение |
|---|---:|---:|---|
| `src/lib/` (без `build/`) | 74 | 5 995 | Чистая логика, кодеки wire-форматов, HTML-шаблоны |
| `src/lib/build/` | 15 | 823 | `astro:content`, audience-фильтр, ThumbHash |
| `src/scripts/` | 44 | 3 843 | Клиентские скрипты (`133.6 KB` raw TS) |
| `src/components/` | 28 | 4 644 | `.astro`-компоненты + scoped SCSS |
| `src/layouts/` | 2 | 200 | `base-layout.astro`, `app-layout.astro` |
| `src/pages/` | 21 | 873 | Маршруты и статические JSON-эндпоинты |
| `src/styles/` | 17 | 1 287 | Токены, миксины, базовые и общие стили |

### Сильные стороны

1. **Реально работающие слои и границы импортов.** В [eslint.config.mjs](../../eslint.config.mjs#L86-L208) заблокированы как статические, так и литеральные динамические импорты между `src/lib`, `src/lib/build`, `src/scripts` и `pipeline`, плюс запрет браузерных/Node-глобалов в `src/lib`. Это редкий случай, когда слои держатся не «на честном слове».
2. **Единые источники правды и drift-тесты.** [preferences-config.ts](../../src/lib/preferences-config.ts) питает и inline [boot-script.ts](../../src/lib/boot-script.ts), и runtime-стор; [registry.ts](../../src/lib/shortcuts/registry.ts) проверяется тестом `tests/hotkeys-drift.test.ts`; choke-point приватности (`src/lib/build/chronicle.ts`) проверяется `tests/audience-choke-point.test.ts`.
3. **Умная модель доставки для shared hosting.** Медиа вынесены из сборки Astro, таймлайн отдаёт 60 фото в HTML + компактные кортежи по годам, Zod не попадает в браузер (заменён ручными guard-декодерами), bfcache аккуратно учтён в [page-lifecycle.ts](../../src/scripts/page-lifecycle.ts).

### Проблемы

1. **Избыточный статический граф стартового бандла `app.ts`.** [app.ts](../../src/scripts/app.ts) грузится на **каждой** странице и статически тянет 32 TS-файла (`111.4 KB` raw TS, `33.5 KB` gzip исходников; оценка после min+gz: **~12–16 KB**):
   - [grid-gestures.ts](../../src/scripts/grid-gestures.ts) (147 строк) и [grid-scrub.ts](../../src/scripts/grid-scrub.ts) (120 строк) импортируются статически даже на `/photo/`, `/map/` и `/login/`, где сетки нет (для `grid-gestures` есть только runtime-проверка `if (isGridPage(pageKind()))`).
   - [rail.ts](../../src/scripts/rail.ts) (102 строки) импортируется на `/photo/` и `/login/`, хотя на `/photo/` нет навигационного рейла.
   - [grid-scrub.ts](../../src/scripts/grid-scrub.ts) тянет [video.ts](../../src/lib/grid/video.ts) → [media-spec.ts](../../src/lib/media-spec.ts) (`9.2 KB`), а [sign-out.ts](../../src/scripts/sign-out.ts) (26 строк) ради двух строковых ключей `RECENTS_KEY`/`TRAIL_KEY` цепляет [recents.ts](../../src/lib/palette/recents.ts) и [trail.ts](../../src/lib/photo/trail.ts) → `photo/context.ts` → `search/query.ts`. Rollup встряхнёт неиспользуемые функции, но модульная связность лишняя.
   - [en.ts](../../src/i18n/en.ts) (`15.1 KB`, 426 строк) — один гигантский `export const en = { ... }`. Из-за вложенного объекта Rollup обычно не может вырезать неиспользуемые ветки (map, download, login, photo info) из стартового бандла.
2. **Дублирование разметки Settings на всех 10 000 страницах.** [base-layout.astro](../../src/layouts/base-layout.astro#L109-L111) рендерит `<SettingsPanel />` на каждой странице, а [settings-panel.astro](../../src/components/settings/settings-panel.astro#L16-L28) вставляет `<SettingsContent />` **дважды** (`idSuffix="dialog"` и `idSuffix="sheet"`). Это лишний статический HTML (и двойной набор элементов для `querySelectorAll("[data-preference]")`) в каждом из ~10 000 файлов `/photo/<id>/index.html`.
3. **Хрупкие строковые контракты DOM ↔ CSS ↔ JS.** В [architecture.md](../../docs/architecture.md#L108-L115) честно признано, что классы и `data-*`-хуки (`.tl-root`, `.tl-item`, `data-overlay`, `data-preference`, `ui-command-item`, URL `/data/*.json`) ничем не проверяются статически. При рефакторинге это главный источник скрытых регрессий.
4. **Отсутствие слоя дизайн-примитивов в `src/styles/` и `src/components/`.** В `src/styles/` есть разрозненные миксины (`icon-button.scss`, `text-button.scss`, `kbd.scss`, `overlay.scss`), но нет базовых токенов радиусов, высот контролов и вариантов кнопок (`primary` / `secondary` / `ghost`), поэтому каждый компонент изобретает геометрию сам.
5. **Разделение по техническому слою (`components/`, `scripts/`, `lib/`) начинает дробить фичи.** Например, палитра размазана по 4 местам: `src/components/command-palette/`, `src/scripts/overlays/palette.ts`, `src/lib/palette/` и `src/pages/data/palette.json.ts`. При текущем масштабе (44 скрипта) это ещё терпимо благодаря хорошей документации, но это уже верхняя граница комфорта.

### Что изменить

- **Разделить инициализацию shell и страниц:** вынести `grid-gestures` и `grid-scrub` в ленивый `import()` (только при `isGridPage(pageKind())`) или в общий grid-скрипт, а `initRail()` запускать из `app-layout.astro` (где рейл реально существует), а не из `base-layout.astro`.
- **Вынести строковые ключи `storage`** (`RECENTS_KEY`, `TRAIL_KEY`, `pc:*`) в крошечный `src/lib/storage-keys.ts` (без зависимостей) — разорвёт лишние импорты из [sign-out.ts](../../src/scripts/sign-out.ts).
- **Разбить [en.ts](../../src/i18n/en.ts)** на именнованные экспорты по доменам (`navStrings`, `settingsStrings`, `paletteStrings`, `photoStrings`, …) с реэкспортом `en` для обратной совместимости (либо передавать 2 строки рейла через `data-*` в HTML, чтобы вообще не тащить `en.ts` в `app.ts`).
- **Свести `<SettingsPanel>` к одному контейнеру** вместо двойного рендера `<SettingsContent>`.
- **Ввести токены UI-контролов в [tokens.scss](../../src/styles/tokens.scss)** и небольшую папку `src/components/ui/` (или единый `src/styles/controls.scss`) для кнопок, переключателей, сегментов и инпутов.
- **Собрать строковые маршруты `/data/*.json` в один модуль** `src/lib/data-routes.ts` (как уже сделано для `photoHref` и `collectionHref`), чтобы избежать ручного поиска по репозиторию.

---

## Ванильный TS vs фреймворк

### Вердикт: **оставить ванильный TypeScript**

Переход на UI-фреймворк (даже сверхлёгкий) в этом проекте **не окупится**. Причина видна в раскладке реального кода `src/scripts/` (`3 843` строки):

1. **~58% клиентского кода (~2 230 строк) — императивная браузерная механика, которую фреймворк не упрощает:**
   - [photo/zoom.ts](../../src/scripts/photo/zoom.ts) (253), [photo/gestures.ts](../../src/scripts/photo/gestures.ts) (190), [photo/swipe.ts](../../src/scripts/photo/swipe.ts) (94), [photo/video-swipe.ts](../../src/scripts/photo/video-swipe.ts) (79), [grid-gestures.ts](../../src/scripts/grid-gestures.ts) (147) — pointer/touch/wheel-математика и `transform`.
   - [map.ts](../../src/scripts/map.ts) (228) — императивный Leaflet (только `popupContent`, ~45 строк, строит DOM вручную).
   - [download-all.ts](../../src/scripts/download-all.ts) (242) — `showSaveFilePicker`, `AbortController`, потоковый ZIP (на DOM-обвязку фаз уходит ~60 строк).
   - [photo/video.ts](../../src/scripts/photo/video.ts) (140), [grid-scrub.ts](../../src/scripts/grid-scrub.ts) (120), [hotkeys.ts](../../src/scripts/hotkeys.ts) (87), [photo/keys.ts](../../src/scripts/photo/keys.ts) (77), [photo/warm.ts](../../src/scripts/photo/warm.ts) (68), [photo/info-transition.ts](../../src/scripts/photo/info-transition.ts) (63), [photo/back.ts](../../src/scripts/photo/back.ts) (58), [copy-link.ts](../../src/scripts/copy-link.ts) (45) и мелкие утилиты.
2. **Где фреймворк реально сократил бы код (всего 3–4 узла):**
   - **Command Palette** ([overlays/palette.ts](../../src/scripts/overlays/palette.ts) 314L + [lib/palette/markup.ts](../../src/lib/palette/markup.ts) 71L = **385 строк**): самое «фреймворкоёмкое» место сайта — состояние загрузки/запроса/развёрнутых групп, рендер сгруппированного списка, пустое состояние, кнопка Retry. На Preact/Svelte/Solid это ~170–220 строк → экономия **~150–200 строк**.
   - **Страница поиска** ([search.ts](../../src/scripts/search.ts) **151 строка**): чипы, `hidden`-флаги, «Показать ещё», `popstate`. На фреймворке ~80–100 строк → экономия **~50–70 строк**.
   - **Синхронизация контролов настроек и рейла** ([preferences/controls.ts](../../src/scripts/preferences/controls.ts) 104L + [bind.ts](../../src/scripts/preferences/bind.ts) 14L + часть [rail.ts](../../src/scripts/rail.ts) ~40L): экономия **~60–90 строк**. Сам [preferences/store.ts](../../src/scripts/preferences/store.ts) (160L) + [theme.ts](../../src/scripts/preferences/theme.ts) (68L) почти не сожмётся — там валидация, cookie, `localStorage`, `storage`-события между вкладками, `around`-хук для `startViewTransition` и `resync()` для bfcache.
   - **Shortcuts dialog** ([overlays/shortcuts.ts](../../src/scripts/overlays/shortcuts.ts) 32L + [lib/shortcuts/markup.ts](../../src/lib/shortcuts/markup.ts) 110L) и мелкий DOM в `download-all.ts`/`map.ts`/`timeline-loader.ts`: экономия **~50–80 строк**.
   - При этом [photo/context.ts](../../src/scripts/photo/context.ts) (133L) и [timeline-loader.ts](../../src/scripts/timeline-loader.ts) (216L) трогать островом вредно: фотостраница и первые 60 фото таймлайна рендерятся статически в HTML для мгновенного LCP и работы без JS; делать их гидратируемым островом — значит дублировать данные в `props` (раздувая HTML на 10 000 страницах) и терять простоту `renderItem`.

### Сравнение вариантов (ориентировочные оценки для этого проекта)

| Вариант | Экономия кода | Цена в JS (min+gz, оценка) | Влияние на загрузку / гидратацию | Что станет хуже |
|---|---:|---:|---|---|
| **Ванильный TS (текущий)** | 0 | 0 KB runtime | Нулевая гидратация; ~12–16 KB shell (можно сжать до ~8–10 KB) | Ручной `innerHTML` + `escapeHtml` в 4 модулях; чуть больше клея в `palette.ts` и `search.ts` |
| **Astro Islands + Preact (+ Signals)** | ~300–420 строк | ~4.5 KB (`preact`) + ~1.5 KB (`@preact/signals`) + ~1–2 KB адаптер Astro = **~7–8 KB** | При `client:idle`/`client:only` только для палитры, настроек и `/search/` — LCP не пострадает | Две шаблонные системы (`.astro` + JSX), потеря единого `renderItem` между SSR и клиентом (или дублирование), два способа стилизации (Astro scoped SCSS vs JSX), ручная синхронизация с `<html>` data-атрибутами и bfcache |
| **Astro Islands + Svelte 5 (runes)** | ~350–450 строк | ~3–6 KB базовый runtime + скомпилированный код островов (**~8–14 KB** суммарно) | Аналогично при отложенной гидратации | Второй язык шаблонов (`.svelte` + `.astro`), отдельная история со scoped SCSS и `stylelint`, перестройка сборки и `check:dead` |
| **Astro Islands + Solid** | ~300–400 строк | ~7–9 KB runtime + адаптер | Аналогично | То же дублирование шаблонов (JSX + `.astro`), тяжелее отладка без VDOM-инструментов |
| **Alpine / petite-vue** | ~150–250 строк | ~15 KB (Alpine) / ~6 KB (petite-vue, проект фактически заброшен) | Парсинг директив в DOM, но без JSX | Теряется строгий TypeScript в выражениях внутри HTML-атрибутов (прямой конфликт с политикой `strict TS`, `no any`, `check:dead`) |
| **Lit** | ~150–250 строк | ~6–7 KB | Shadow DOM ломает глобальные токены/стили (или приходится отключать его), SSR в Astro нетривиален | Худшее из двух миров: бойлерплейт Custom Elements без ощутимого выигрыша в читаемости |

### Итоговая рекомендация по фреймворку

**Не вводить фреймворк.** Выигрыш в ~300–400 строк (менее 10% от `src/scripts/` и <3% от `src/`) не оправдывает раскол проекта на две шаблонные системы, потерю единых чистых рендереров в `src/lib/` и усложнение `eslint`/`stylelint`/`check:dead`/bfcache.

**Единственное исключение на будущее:** если палитра, `/search/` и настройки разрастутся в сложные многоэкранные формы (фильтры с датами, мультивыбор, редактирование тегов), тогда точечно добавить **Preact** (`client:only="preact"` / ленивый `render()` по клику — без SSR-гидратации на начальной загрузке) только для **Command Palette** и **`/search/`**. Сегодня для этого объёма логики нет.

---

## UI kit (`@ui-sdk/web`)

### Вердикт: **удалить `@ui-sdk/web` и `@ui-sdk/core`**

Использование Vercel `@ui-sdk/web@0.1.0-beta.5` здесь **не оправдано** по четырём объективным причинам:

1. **Несоразмерный вес бандла.** Измерение реального графа импортов в `node_modules/@ui-sdk` (уже за вычетом неиспользуемых реэкспортов barrel-файла `renderer.js`):

| Компонент | Где используется | Файлов в графе | Unminified JS | Gzip (от unmin) | Оценка min+gz |
|---|---|---:|---:|---:|---:|
| `@ui-sdk/web/tooltip` | [rail-tip.astro](../../src/components/navigation-rail/rail-tip.astro) (грузится на `requestIdleCallback` на **каждой** десктопной странице!) | 61 | **285.8 KB** | 73.3 KB | **~35–45 KB** |
| `@ui-sdk/web/dialog` | [dialog-shell.astro](../../src/components/dialog-shell/dialog-shell.astro), [command-palette.astro](../../src/components/command-palette/command-palette.astro) | 66 | **300.8 KB** | 76.6 KB | **~38–48 KB** |
| `@ui-sdk/web/drawer` | [settings-panel.astro](../../src/components/settings/settings-panel.astro) | 82 | **400.5 KB** | 100.0 KB | **~50–62 KB** |
| `@ui-sdk/web/segmented-control` | [text-segmented-control.astro](../../src/components/settings/text-segmented-control.astro), [grid-scale-control.astro](../../src/components/settings/grid-scale-control.astro) | 36 | **168.1 KB** | 42.2 KB | **~20–26 KB** |
| `@ui-sdk/web/command` | [command-palette.astro](../../src/components/command-palette/command-palette.astro) (`filter="false"`!) | 61 | **263.6 KB** | 67.1 KB | **~33–42 KB** |
| **Все 5 вместе** | — | **124** | **554.3 KB** | **138.0 KB** | **~65–85 KB** |

Для сравнения: **все 44 собственных скрипта сайта (`src/scripts/`)** вместе взятые весят `133.6 KB` исходного TS (с типами и комментариями) и `38.6 KB` gzip до минификации (~18–25 KB min+gz). Один только тултип для 6 иконок в сайдбаре тащит `define-element.js` (45 KB) + `popup.js` (29.2 KB) + `position.js` (17.8 KB) + ядро рендерера и форм — **тяжелее всего остального JS на странице в 2–3 раза**.

2. **Реальное трение с API и костыли в коде:**
   - [overlays/palette.ts](../../src/scripts/overlays/palette.ts#L211-L227): вызов приватного контроллера через `Reflect.get(command, "api")` + двойной `setValue` с `requestAnimationFrame`, потому что «setting the `value` property would freeze the arrow keys» и «the command keeps a still-visible highlight after its own query change». При этом фильтрация `ui-command` вообще выключена (`filter="false"`), а рендер списка уже свой.
   - [overlays/bind-dialog.ts](../../src/scripts/overlays/bind-dialog.ts#L26-L27): `Reflect.set(element, "open", true/false)` из-за слабой типизации кастомных элементов.
   - [preferences/controls.ts](../../src/scripts/preferences/controls.ts#L38-L43): приходится писать одновременно `default-value` и `value`, потому что `ui-segmented-control` ещё не прошёл upgrade.
   - [rail-grid-scale.astro](../../src/components/navigation-rail/rail-grid-scale.astro) уже прекрасно обходится без `ui-segmented-control` обычными `<button aria-pressed>`.
3. **Риск зависимости `0.1.0-beta.5`.** Продукт на ранней бете с непредсказуемыми breaking changes в атрибутах, событиях и внутренней архитектуре (и уже зафиксированным в [architecture.md](../../docs/architecture.md#L392-L395) планом отступления на нативные `<dialog>` / `popover`).
4. **Нулевой визуальный вклад.** `@ui-sdk/web` — headless-библиотека: она вообще не решает задачу визуальной консистентности контролов (что наглядно видно по скриншоту Settings).

### Сравнение альтернатив

| Альтернатива | Вес (оценка min+gz) | Подходит ли Photo Chronicle | Минусы |
|---|---:|---|---|
| **Свой тонкий слой на нативных HTML-примитивах (`<dialog>`, `popover`, `<input type="radio">`, `<input type="range">`) + ~300 строк TS** | **~2–4 KB** | **Идеально.** Совпадает с духом проекта («keep the dependency list short»), 100% контроль над стилями, нулевая внешняя зависимость, полная совместимость с Astro и `pnpm check:dead` | Нужно написать и покрыть тестами ~300–350 строк (listbox-навигация палитры, `dialog` backdrop/scroll-lock, позиционирование тултипа, опциональный swipe-down для мобильного sheet) |
| **Shoelace / Web Awesome** | ~15–35 KB за 5 компонентов + Lit | **Плохо.** Shadow DOM затрудняет интеграцию с вашими CSS-токенами и `@layer`/SCSS, приносит свой визуальный язык (снова борьба за совпадение с Dosis/Nunito/gold) | Shadow DOM, Lit в зависимостях, тяжёлый для 5 контролов |
| **Ark UI / Zag.js** | ~15–25 KB (машины состояний) | **Неоптимально.** Ark требует React/Solid/Vue/Svelte; голый Zag.js без фреймворка требует ручного `spreadProps` в DOM — будет больше бойлерплейта, чем свой код под 5 конкретных виджетов | Лишняя абстракция под 5 простых виджетов |
| **Radix / Base UI / Melt UI** | — | **Несовместимы** без React/Svelte | Навязывают фреймворк (в [architecture.md](../../docs/architecture.md#L730) Base UI уже справедливо отвергнут) |
| **Open Props** | ~1–3 KB CSS | **Не замена виджетам**, только готовые CSS-токены. Но вам не нужны 300 чужих переменных — достаточно ~15 собственных токенов в [tokens.scss](../../src/styles/tokens.scss) | Чужая система именования рядом с уже сложившимися токенами `paulbu.com` |

### Рекомендуемый вариант: **свои нативные контролы + минимальный TS**

Что конкретно заменяет каждый из 5 виджетов `@ui-sdk/web`:

1. **`ui-segmented-control` → нативный `<fieldset role="radiogroup">` + скрытый `<input type="radio">` + `<label>`** (~0 строк нового JS, упрощает [controls.ts](../../src/scripts/preferences/controls.ts)): браузер сам даёт стрелки ←/→, единый Tab-stop, `change`-событие, состояние `:checked` без FOUC и без upgrade.
2. **`ui-dialog` → нативный `<dialog>` + `showModal()`** (~50–70 строк в `bind-dialog.ts`): top-layer, `::backdrop`, `Escape` (`cancel`-событие), focus trap, `inert` фона и возврат фокуса встроены в браузер. Добавить нужно только закрытие по клику в backdrop, `scrollbar-gutter`/scroll-lock через уже существующий `html[data-overlay]` и анимацию через `@starting-style` / CSS.
3. **`ui-drawer` → тот же `<dialog>` с мобильной раскладкой** (`inset: auto 0 0; margin: auto 0 0; width: 100%; border-radius: ...`) + при желании ~40 строк swipe-down на `PointerEvent` (аналогично уже написанному [photo/swipe.ts](../../src/scripts/photo/swipe.ts)). Попутно исчезает двойной рендер `<SettingsContent />`.
4. **`ui-tooltip` → один общий `<div popover="manual" role="tooltip">`** (~50–60 строк в `rail.ts`): живёт в top-layer (не обрезается `overflow: auto` у `.rail`), позиционируется по `getBoundingClientRect()` триггера справа от рейла, показывается по `pointerenter`/`focusin` и скрывается по `pointerleave`/`focusout`/`Escape`. Вес падает с **285.8 KB unmin** до **< 1 KB**.
5. **`ui-command` → свой listbox-контроллер в [overlays/palette.ts](../../src/scripts/overlays/palette.ts)** (~90–120 строк): `role="combobox"`, `aria-controls`, `aria-activedescendant`, `role="listbox"`, `role="option"`, `ArrowDown`/`ArrowUp` с зацикливанием, `Enter`, `pointermove` для подсветки. Исчезают `Reflect.get(command, "api")`, `as-child` и `requestAnimationFrame`-костыли; при этом уже имеющийся e2e-сьют Playwright по палитре и WebKit-смоук сразу проверит регрессии.

---

## Несогласованность контролов настроек

На скриншоте окна **SETTINGS** все шесть видимых контролов выглядят так, будто собраны из разных макетов. Аудит кода показывает точные причины.

### Таблица расхождений (измерено в коде)

| Элемент | Источник | Высота (визуальная / hit) | `border-radius` | Рамка | Шрифт / регистр / трекинг | Заливка / акцент |
|---|---|---:|---:|---|---|---|
| Панель диалога | [overlay.scss:24-30](../../src/styles/overlay.scss#L24-L30) | — | **`8px`** | `1px solid --shell-border` (12%) | Заголовок: Dosis `1.25rem` 600 UPPER `0.06em` | `--color-background` |
| `SYSTEM / LIGHT / DARK` и `FULL / COMPACT` | [text-segmented-control.astro:31-65](../../src/components/settings/text-segmented-control.astro#L31-L65) | **`44px`** (`42px` + 2px border) | **`10px`** *(больше, чем `8px` у самого диалога!)* | `1px solid --tint-line` (25%) | Dosis `1rem` 600 UPPER **`0.04em`** | Выбранный: сплошной `#ffd700` |
| `Grid size` (на `/photo/` и мобилке) | [grid-scale-control.astro:39-77](../../src/components/settings/grid-scale-control.astro#L39-L77) | **`44px`** | **`10px`** | нет | Иконка 24 px | Выбранный: **полупрозрачный** `#ffd700` (35%) |
| `Spacing` slider | [spacing-control.astro:33-105](../../src/components/settings/spacing-control.astro#L33-L105) | трек `2px`, бегунок `20px` / hit `44px` | **`50%`** (круг) | **`2px solid --color-text`** (тяжёлая чёрная обводка) + локальный `--ink` (45%) | — | Сплошной `#ffd700` |
| `Group by month` / `Play videos` switches | [settings-content.astro:259-308](../../src/components/settings/settings-content.astro#L259-L308) | трек **`24px`** (`52×24`) / hit `44px` | **`12px`** (pill) + кружок `50%` | У трека нет; у кружка `box-shadow` 1px 30% | — | Выкл: `--tint-line` (25%); вкл: сплошной `#ffd700` |
| Кнопка `?` (Keyboard shortcuts) | [settings-content.astro:131-134](../../src/components/settings/settings-content.astro#L131-L134) + [kbd.scss:3-18](../../src/styles/kbd.scss#L3-L18) | **`~26px`** (`min-width: 28px`, `padding: 2px 8px`) | **`4px`** | `1px solid --tint-line`, **`border-bottom-width: 2px`** | Dosis `0.875rem` 600 `0.04em` | `--tint-faint` (5%) |
| Кнопка `SIGN OUT` | [settings-content.astro:249-256](../../src/components/settings/settings-content.astro#L249-L256) + [text-button.scss:3-16](../../src/styles/text-button.scss#L3-L16) | **`40px`** | **`0px`** (острые углы!) | нет (`border: 0`) | Dosis **`1rem`** *(баг!)* 600 UPPER **`0.06em`** | Сплошной `#ffd700` (primary CTA!) |

### Первопричины

1. **Нет токенов геометрии контролов.** В [tokens.scss](../../src/styles/tokens.scss) заданы цвета, шрифты и `z-index`, но **ни одного** `--radius-*` и **ни одного** `--control-h`. В результате по всему `src/` расплодилось 14 разных `border-radius` (`0`, `1px`, `2px`, `4px`, `6px`, `8px`, `10px`, `11px`, `12px`, `16px`, `20px`, `22px`, `50%`, `999px`), а внутри одного диалога соседствуют `0px`, `4px`, `8px`, `10px`, `12px` и `50%`.
2. **Нарушение иерархии акцента и собственного дизайн-принципа.** В [ui-spec.md](../../docs/ui-spec.md#L11-L13) зафиксировано: золото `#ffd700` живёт в навигации, остальные поверхности нейтральны. В Settings же сплошным ярко-жёлтым покрашено всё подряд: выбранный `LIGHT`, выбранный `FULL`, бегунок слайдера, активный тумблер и кнопка `SIGN OUT`. В итоге `SIGN OUT` (вторичное/разрушительное действие) визуально кричит громче, чем весь диалог, и конкурирует с активными состояниями настроек.
3. **Два конкретных CSS-бага в [settings-content.astro](../../src/components/settings/settings-content.astro):**
   - **Строки 249–256 (`.sign-out`):** `font-size: 0.875rem` стоит **до** `@include text-button.text-button`, который внутри ([text-button.scss:5](../../src/styles/text-button.scss#L5)) задаёт `font-size: 1rem` и перетирает задуманные `0.875rem`. Также `text-button` не задаёт `border-radius`, оставляя острый прямоугольник `0px` (такой же резкий стиль, как на странице логина, который в окне со скруглениями `8px`/`10px` выглядит чужеродно).
   - **Строки 262, 279–307 (`.switch`):** ширина трека `52px`, левый отступ кружка `3px`, диаметр кружка `18px`. В состоянии `:checked` задано `translate: 24px 0`, что ставит правый край кружка на `3 + 18 + 24 = 45px` — справа остаётся **7 px** жёлтого поля против **3 px** слева (это прямо видно на скриншоте у `Group by month`). Корректный сдвиг: `52 - 3 - 18 - 3 = 28px` (а лучше уменьшить трек до `44×24px` с `translate: 20px 0`, чтобы тумблер был компактнее и пропорциональнее).
4. **Неочевидная роль строки `Keyboard shortcuts`.** В разметке вся строка — кликабельная кнопка (`<button class="row row--link">`), а `?` справа — лишь хинт `<kbd>`. Но на скриншоте у строки нет ни шеврона `›`, ни визуального признака интерактивности, поэтому глаз воспринимает маленький квадратик `?` как кривую мини-кнопку.
5. **Переусложнённая типографика контролов.** Заголовок диалога, заголовки секций (`APPEARANCE`, `GRID`), сегменты (`SYSTEM / LIGHT / DARK`, `FULL / COMPACT`) и кнопка `SIGN OUT` используют узкий заглавный Dosis, тогда как подписи строк (`Theme`, `Spacing`, `Sidebar`) — спокойный Nunito sentence-case. В тесной форме настроек крупные заглавные Dosis-таблетки визуально «давят» на левую колонку подписей.

### Конкретный план починки Settings (дизайн-система + CSS)

1. **Добавить геометрические токены в [tokens.scss](../../src/styles/tokens.scss):**
   - `--radius-sm: 4px;` (keycaps `<kbd>`, мелкие бейджи)
   - `--radius-md: 6px;` (контролы: кнопки, segmented-control, инпуты, чипы — строго меньше `--radius-lg` панели!)
   - `--radius-lg: 10px;` (панели диалогов — тогда вложенный `6px` внутри `10px` с `24px` padding визуально концентричен)
   - `--radius-pill: 999px;` (тумблеры, круги, видео-бейджи)
   - `--control-h: 36px;` (визуальная высота кнопок и сегментов в десктопном диалоге; на touch/mobile — `44px`, при сохранении 44px hit-area там, где нужно).
2. **Унифицировать визуальный язык всех контролов в диалоге:**
   - **Единый шрифт контролов внутри форм/настроек:** перевести подписи опций в сегментах (`System / Light / Dark`, `Full / Compact`) и кнопку `Sign out` на `--font-main` (Nunito, `0.875rem`, `font-weight: 600`, sentence case, без `text-transform: uppercase`) — либо, если принципиально оставить Dosis, использовать **единый** `font-size: 0.875rem` и `letter-spacing: 0.05em` везде и не смешивать `1rem` + `0.875rem`. Первый вариант (Nunito sentence case) сделает диалог радикально спокойнее и вернёт Dosis его роль из `ui-spec.md` (навигация и заголовки).
   - **Segmented control (`Theme`, `Sidebar`):** стиль «трек + активная плашка» (как в macOS/Apple Settings): общий фон `--tint-faint` с рамкой `1px solid var(--shell-border)`, `padding: 3px`, `border-radius: var(--radius-md)` (`6px`), высота `36px` (mobile `44px`); активный сегмент — приподнятая светлая плашка (`--color-background` + тонкая тень/бордер в светлой теме, приподнятая поверхность в тёмной) **без сплошной жёлтой заливки** (или тонкий золотой акцент, согласованный с мягким золотом в `grid-scale-control.astro`). Внутренние вертикальные перегородки убрать.
   - **Spacing slider ([spacing-control.astro](../../src/components/settings/spacing-control.astro)):** убрать локальный `--ink` (использовать `--tint-line`), убрать тяжёлую `2px solid var(--color-text)` обводку бегунка — сделать бегунок в том же языке, что и кружок тумблера: `18px`, `--color-background` (или мягкий акцент) с `1px solid var(--tint-line)` + лёгкая тень, а активный участок/засечки — аккуратнее (`1px` × `8px`).
   - **Switches ([settings-content.astro](../../src/components/settings/settings-content.astro)):** исправить геометрию (`width: 44px`, трек `44×24px`, кружок `18px`, `inset: 3px`, checked `translate: 20px 0` — идеально симметричные `3px` с обеих сторон).
   - **Строка `Keyboard shortcuts`:** добавить справа неброский шеврон `chevronRight` рядом с `<kbd>?</kbd>` (тогда сразу ясно, что вся строка — переход в диалог, а `?` — горячая клавиша, а не квадратная кнопка).
   - **Кнопка `Sign out`:** убрать `@include text-button.accent` (сплошной жёлтый), сделать её **secondary/outline-кнопкой** той же высоты (`var(--control-h)`, `36px` / `44px` mobile), с тем же `border-radius: var(--radius-md)` (`6px`) и `border: 1px solid var(--tint-line)`, прозрачным фоном и `--tint-hover` при наведении. И починить порядок `@include` в `.sign-out` (или вынести варианты `.btn--primary` / `.btn--secondary` в общий миксин).

---

## Приоритетный план

| # | Задача | Что даёт | Оценка трудозатрат |
|---:|---|---|---|
| 1 | **Починить визуал Settings и ввести токены контролов** ([tokens.scss](../../src/styles/tokens.scss), [settings-content.astro](../../src/components/settings/settings-content.astro), [text-segmented-control.astro](../../src/components/settings/text-segmented-control.astro), [spacing-control.astro](../../src/components/settings/spacing-control.astro), [text-button.scss](../../src/styles/text-button.scss)) | Немедленно убирает визуальный разнобой в Settings, фиксит баги `font-size` у `SIGN OUT` и `translate` у тумблеров, задаёт единую шкалу радиусов и высот | **0.5–1 день** |
| 2 | **Убрать `@ui-sdk/web/tooltip` из рейла** ([rail-tip.astro](../../src/components/navigation-rail/rail-tip.astro), [rail.ts](../../src/scripts/rail.ts)) — заменить на один общий `popover="manual"` + позиционирование по `getBoundingClientRect()` | Сразу снимает **~35–45 KB min+gz** (`285.8 KB` unmin) с фоновой загрузки каждой десктопной страницы; самый высокий ROI по скорости | **0.5 дня** |
| 3 | **Заменить `ui-segmented-control` на нативный `radiogroup` (`<input type="radio">`)** ([text-segmented-control.astro](../../src/components/settings/text-segmented-control.astro), [grid-scale-control.astro](../../src/components/settings/grid-scale-control.astro), [preferences/controls.ts](../../src/scripts/preferences/controls.ts)) | Убирает хак `default-value` + `value`, убирает upgrade-задержку и `168 KB` unmin | **0.5 дня** |
| 4 | **Заменить `ui-dialog` и `ui-drawer` на нативный `<dialog>` и убрать двойной рендер `<SettingsContent>`** ([dialog-shell.astro](../../src/components/dialog-shell/dialog-shell.astro), [settings-panel.astro](../../src/components/settings/settings-panel.astro), [overlays/bind-dialog.ts](../../src/scripts/overlays/bind-dialog.ts), [overlays/settings.ts](../../src/scripts/overlays/settings.ts)) | Убирает `ui-dialog`/`ui-drawer`, уменьшает HTML каждой из ~10 000 страниц, убирает `Reflect.set(element, "open", ...)`; проверить WebKit e2e-смоук (`pnpm test:e2e:webkit`) | **1–1.5 дня** |
| 5 | **Заменить `ui-command` собственным listbox-контроллером и удалить `@ui-sdk/*` из `package.json`** ([command-palette.astro](../../src/components/command-palette/command-palette.astro), [overlays/palette.ts](../../src/scripts/overlays/palette.ts), [lib/palette/markup.ts](../../src/lib/palette/markup.ts)) | Полностью снимает зависимость от `0.1.0-beta.5` (`-554 KB` unmin суммарно), удаляет `Reflect.get(command, "api")` и `requestAnimationFrame`-костыли | **1–1.5 дня** |
| 6 | **Почистить стартовый бандл `app.ts`** (ленивый импорт `grid-gestures`/`grid-scrub`, перенос `initRail` в `app-layout.astro`, отдельный `storage-keys.ts`, разбиение экспортов `en.ts`) | Сокращает initial JS на `/photo/`, `/map/`, `/login/` и делает граф зависимостей чище | **0.5–1 день** |
| 7 | **Собрать `/data/*.json` в `src/lib/data-routes.ts`** и довести единые токены радиусов до остальных страниц ([search/index.astro](../../src/pages/search/index.astro), [login/index.astro](../../src/pages/login/index.astro)) | Убирает остаточную хрупкость строковых маршрутов и выравнивает дизайн-язык по всему сайту | **0.5 дня** |
