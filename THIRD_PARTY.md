# Сторонние компоненты

Для локального чтения и записи Excel используется ExcelJS 4.4.0 (MIT). Библиотека размещена в `site/vendor/exceljs-4.4.0.min.js`; приложение не загружает её с внешнего CDN и не отправляет ей данные по сети. Текст лицензии находится рядом в `exceljs-LICENSE.txt`.

Исходник: https://github.com/exceljs/exceljs/tree/v4.4.0

SHA-256 поставляемого JavaScript: `7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9`.

`jsdom` и `@napi-rs/canvas` используются только в автоматических тестах. Приложению Node.js и эти тестовые зависимости не нужны.

Шрифт «Lesnoy Sans» для PDF печати — переименованная сокращённая версия Liberation Sans Regular. Включает латиницу, кириллицу и основные знаки. Шрифт встраивается в PDF локально; исходное семейство: https://github.com/liberationfonts/liberation-fonts. Лицензия SIL Open Font License 1.1 и сведения об авторских правах: `vendor/lesnoy-sans-OFL.txt`.
