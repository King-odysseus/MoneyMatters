/* Mockup theme switcher. Loaded from <head> on every mockup page (no defer)
   so the theme is applied before first paint and there is no flash of the
   wrong theme. The theme lives in data-theme on <html> and matches the
   :root[data-theme="dark"] selectors in tokens.css. */
(function () {
  "use strict";

  var KEY = "mm-theme";
  /* Sidebar collapse state gets its own key so theme and layout
     preferences survive independently of each other. */
  var SIDEBAR_KEY = "mm-sidebar";

  function systemTheme() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch (e) {
      return "light";
    }
  }

  function storedTheme() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : null;
    } catch (e) {
      // Private browsing or storage disabled: fall back to system preference.
      return null;
    }
  }

  function apply(theme) {
    document.documentElement.setAttribute("data-theme", theme);
  }

  function storedCollapsed() {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "collapsed";
    } catch (e) {
      return false;
    }
  }

  function applyCollapsed(collapsed) {
    if (collapsed) {
      document.documentElement.setAttribute("data-collapsed", "1");
    } else {
      document.documentElement.removeAttribute("data-collapsed");
    }
  }

  apply(storedTheme() || systemTheme());
  /* Restore collapse before first paint too, so a collapsed visit on one
     page does not flash a full sidebar on the next. */
  applyCollapsed(storedCollapsed());

  // Build the floating toggle button once the DOM is ready.
  document.addEventListener("DOMContentLoaded", function () {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";

    function render() {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      button.textContent = "Switch to " + next + " theme";
      button.setAttribute("aria-label", "Switch to " + next + " theme");
    }
    render();

    button.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      apply(next);
      try {
        localStorage.setItem(KEY, next);
      } catch (e) {
        // Choice just will not persist; the page still switches for this visit.
      }
      render();
    });

    document.body.appendChild(button);

    buildSidebarToggle();
  });

  /* Icon-rail collapse toggle. Only pages with a .sidebar get the button;
     auth and onboarding mockups are untouched. Nav links carry only an icon
     when collapsed, so each keeps its page name as title and aria-label. */
  function buildSidebarToggle() {
    var sidebar = document.querySelector(".sidebar");
    if (!sidebar) {
      return;
    }

    var navLinks = sidebar.querySelectorAll("nav a");
    var button = document.createElement("button");
    button.type = "button";
    button.className = "sidebar-toggle";

    var CHEVRON_LEFT = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
    var CHEVRON_RIGHT = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';

    function render() {
      var collapsed = document.documentElement.getAttribute("data-collapsed") === "1";
      button.innerHTML = collapsed ? CHEVRON_RIGHT : CHEVRON_LEFT;
      var label = collapsed ? "Expand sidebar" : "Collapse sidebar";
      button.setAttribute("aria-label", label);
      button.title = label;
      for (var i = 0; i < navLinks.length; i++) {
        var link = navLinks[i];
        if (collapsed) {
          link.setAttribute("title", link.textContent.trim());
          link.setAttribute("aria-label", link.textContent.trim());
        } else {
          link.removeAttribute("title");
          link.removeAttribute("aria-label");
        }
      }
    }
    render();

    /* Chip and toggle share one footer row (.sidebar-footer): the button used
       to sit absolutely below the chip, which stacked the two. Wrap them when
       a user chip exists; without one the button stays a direct child. */
    var footer = sidebar;
    var chip = sidebar.querySelector(".user-chip");
    if (chip) {
      footer = document.createElement("div");
      footer.className = "sidebar-footer";
      sidebar.insertBefore(footer, chip);
      footer.appendChild(chip);
    }

    button.addEventListener("click", function () {
      var collapsed = document.documentElement.getAttribute("data-collapsed") !== "1";
      applyCollapsed(collapsed);
      try {
        localStorage.setItem(SIDEBAR_KEY, collapsed ? "collapsed" : "expanded");
      } catch (e) {
        // Storage unavailable: the choice applies for this visit only.
      }
      render();
    });

    footer.appendChild(button);
  }
})();