/* Переключатель светлой/тёмной темы. Тема ставится inline-скриптом в <head> до отрисовки. */
(function () {
  var root = document.documentElement;
  var btn = document.getElementById("theme-toggle");
  var meta = document.querySelector('meta[name="theme-color"]');
  function apply(dark) {
    root.setAttribute("data-theme", dark ? "dark" : "light");
    if (meta) meta.setAttribute("content", dark ? "#0c1220" : "#f6f8fc");
    if (btn) btn.setAttribute("aria-label", dark ? "Включить светлую тему" : "Включить тёмную тему");
  }
  function isDark() {
    return root.getAttribute("data-theme") === "dark";
  }
  apply(isDark());
  if (btn) {
    btn.addEventListener("click", function () {
      var dark = !isDark();
      apply(dark);
      try {
        localStorage.setItem("theme", dark ? "dark" : "light");
      } catch (e) {}
    });
  }
})();