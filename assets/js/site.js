(() => {
  const menuToggle = document.querySelector(".menu-toggle");
  const navigation = document.getElementById("site-nav");

  function setMenu(open) {
    if (!menuToggle || !navigation) return;
    navigation.classList.toggle("is-open", open);
    menuToggle.setAttribute("aria-expanded", String(open));
    const label = menuToggle.querySelector(".sr-only");
    if (label) label.textContent = open ? "Закрыть меню" : "Открыть меню";
  }

  if (menuToggle && navigation) {
    menuToggle.addEventListener("click", () => {
      setMenu(menuToggle.getAttribute("aria-expanded") !== "true");
    });
    navigation.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && navigation.classList.contains("is-open")) {
        setMenu(false);
        menuToggle.focus();
      }
    });
    document.addEventListener("click", (event) => {
      if (!navigation.classList.contains("is-open")) return;
      if (event.target instanceof Node && !navigation.contains(event.target) && !menuToggle.contains(event.target)) {
        setMenu(false);
      }
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 860) setMenu(false);
    });
  }

  const reveals = Array.from(document.querySelectorAll(".reveal"));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reveals.length) return;

  if (reducedMotion || !("IntersectionObserver" in window)) {
    reveals.forEach((element) => element.classList.add("is-visible"));
    return;
  }

  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    },
    { rootMargin: "0px 0px -7% 0px", threshold: 0.08 }
  );
  reveals.forEach((element) => revealObserver.observe(element));
})();
