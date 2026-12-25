# Письмена Нооум-Соэн

Игра-песнь о пиктографическом языке двойной пустынной планеты: девять строк Книги Песен, три главы, 32 знака-росчерка, летопись мира, мастерская свитков и прописи стилуса.

## Запуск

Игра статическая и не требует сборки. Достаточно открыть `index.html` или поднять любой статический сервер в корне проекта:

```bash
python3 -m http.server 3002
# затем открыть http://localhost:3002
```

## Что внутри

- **Путь писца** — 9 песен с подсказками, звёздами за точность и последовательным открытием глав.
- **Книга Песен** — восстановленные строки и листы летописи, открывающиеся по мере прохождения.
- **Словарь** — 32 знака в пяти категориях: форма основы задаёт категорию, внутренняя деталь — смысл.
- **Мастерская** — свободное составление строки справа налево, готовые мотивы и экспорт SVG-свитка.
- **Прописи** — обводка любого знака одним росчерком с оценкой совпадения; лучшие результаты сохраняются.
- **Сохранение** — прогресс, звёзды, звук и лучшие росчерки хранятся в `localStorage` (`nooum_soen_save_v2`).

Шрифты лежат локально в `assets/fonts/`, внешние сети во время игры не нужны.

---

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/XaosFun/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/XaosFun/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/XaosFun/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/XaosFun/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/XaosFun/PlayGround).
- 🛠️ [Check build runs](https://github.com/XaosFun/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/XaosFun/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/XaosFun).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->
