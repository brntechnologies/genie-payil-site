(function () {
  "use strict";

  var nav = document.querySelector("[data-nav]");
  var toggle = document.querySelector("[data-menu-toggle]");
  if (nav && toggle) {
    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", open ? "false" : "true");
      nav.classList.toggle("is-open", !open);
    });
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        toggle.setAttribute("aria-expanded", "false");
        nav.classList.remove("is-open");
      });
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        toggle.setAttribute("aria-expanded", "false");
        nav.classList.remove("is-open");
      }
    });
  }

  // Scroll reveals: below-the-fold blocks fade in and rise 16px as they enter the viewport.
  // The hidden state is added here, never in the HTML, so the page is fully visible without JS.
  // Nothing is hidden for visitors who prefer reduced motion, or when IntersectionObserver is missing.
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!calm && "IntersectionObserver" in window) {
    var targets = document.querySelectorAll(
      ".section-head, .steps li, .tile, .phones li, .grade-tabs, .subjects-foot, .later-note, .name-band > *, " +
      ".safe article, .road article, .schools-note, .cta-panel, .beta-copy, .beta-grid > .form, .faq"
    );
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        io.unobserve(el);
        el.classList.add("is-in");
        // Once it has settled, hand the element back to its normal styles (so hover effects keep their own timing).
        window.setTimeout(function () {
          el.classList.remove("reveal", "is-in");
          el.style.removeProperty("--reveal-delay");
        }, 1000);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    var seen = new Map();
    targets.forEach(function (el) {
      var rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) return; // already on screen: leave it alone, no flash
      var parent = el.parentElement;
      var n = seen.get(parent) || 0;
      seen.set(parent, n + 1);
      el.style.setProperty("--reveal-delay", Math.min(n, 3) * 70 + "ms"); // light stagger for siblings
      el.classList.add("reveal");
      io.observe(el);
    });
  }

  // First step of the request: copy name, email and city into the full form, then take the visitor there.
  // Nothing is sent from the teaser itself.
  var teaser = document.querySelector("[data-teaser]");
  var fullForm = document.querySelector("[data-waitlist-form]");
  if (teaser && fullForm) {
    teaser.addEventListener("submit", function (event) {
      event.preventDefault();
      [["t-name", "parentName"], ["t-email", "email"], ["t-city", "city"]].forEach(function (pair) {
        var from = document.getElementById(pair[0]);
        var to = document.getElementById(pair[1]);
        if (from && to && from.value.trim()) to.value = from.value.trim();
      });
      var next = ["parentName", "email", "city"].map(function (id) { return document.getElementById(id); })
        .filter(function (el) { return el && !el.value; })[0] || fullForm.querySelector('input[name="childGrades"]');
      var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      fullForm.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      if (next && typeof next.focus === "function") next.focus({ preventScroll: true });
    });
  }

  var form = document.querySelector("[data-waitlist-form]");
  if (!form) return;

  var statusEl = form.querySelector("[data-form-status]");
  var submitBtn = document.querySelector("[data-submit]") || form.querySelector("[data-submit]");
  var config = window.GENIE_PAYIL_CONFIG || {};
  var api = typeof config.waitlistApi === "string" ? config.waitlistApi.trim() : "";

  var NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M}' .-]{0,59}$/u;
  var EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
  var PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;
  var TEXT_RE = /^[\p{L}\p{M}\p{N}' .,&()/-]{1,80}$/u;

  var UNREACHABLE =
    "We could not reach the waitlist just now. Your details are still on this page and have not been stored or emailed anywhere else. Please try again shortly, or write to ceo@payil.brn.co.in if this keeps happening.";

  var SUCCESS =
    "Thank you! You are on the Genie Payil beta waitlist. If a place is approved, we will personally send you an invite link, for example on WhatsApp or by message. Email updates are coming later.";

  var OPEN_STATUS =
    "The waitlist is open for requests. If a place is approved, we personally send you an invite link, for example on WhatsApp or by message. Email updates are coming later. A place is not guaranteed.";

  function setStatus(type, message) {
    if (!statusEl) return;
    statusEl.hidden = !message;
    statusEl.className = "form-banner " + (type || "warn");
    statusEl.textContent = message;
  }

  function fieldEl(name) {
    return form.querySelector('[data-field="' + name + '"]');
  }

  function setFieldError(name, message) {
    var wrap = fieldEl(name);
    if (!wrap) return false;
    var err = wrap.querySelector("[data-error]");
    wrap.setAttribute("data-invalid", message ? "true" : "false");
    if (err) {
      err.hidden = !message;
      err.textContent = message || "";
    }
    return Boolean(message);
  }

  function clearErrors() {
    form.querySelectorAll("[data-field]").forEach(function (wrap) {
      wrap.setAttribute("data-invalid", "false");
      var err = wrap.querySelector("[data-error]");
      if (err) {
        err.hidden = true;
        err.textContent = "";
      }
    });
  }

  function buildPayload() {
    clearErrors();
    var data = new FormData(form);
    var errors = 0;

    var parentName = String(data.get("parentName") || "").trim();
    var email = String(data.get("email") || "").trim();
    var phone = String(data.get("phone") || "").trim();
    var city = String(data.get("city") || "").trim();
    var school = String(data.get("school") || "").trim();
    var childrenCount = Number(String(data.get("childrenCount") || "").trim());
    var childGrades = data
      .getAll("childGrades")
      .map(function (value) { return Number(value); })
      .filter(function (grade) { return Number.isInteger(grade); });
    childGrades = childGrades.filter(function (grade, index) {
      return childGrades.indexOf(grade) === index && grade >= 1 && grade <= 12;
    });
    var consent = data.get("consent") === "yes";
    var website = String(data.get("website") || "").trim();

    if (!NAME_RE.test(parentName)) errors += setFieldError("parentName", "Please enter your name.") ? 1 : 0;
    if (!EMAIL_RE.test(email) || email.length > 254) errors += setFieldError("email", "Please enter a valid email address.") ? 1 : 0;
    if (phone && !PHONE_RE.test(phone)) errors += setFieldError("phone", "Please check the phone number, or leave this blank.") ? 1 : 0;
    if (!TEXT_RE.test(city)) errors += setFieldError("city", "Please enter your city.") ? 1 : 0;
    if (school && !TEXT_RE.test(school)) errors += setFieldError("school", "Please check the school name.") ? 1 : 0;
    if (!Number.isInteger(childrenCount) || childrenCount < 1 || childrenCount > 6) {
      errors += setFieldError("childrenCount", "How many children? (1 to 6)") ? 1 : 0;
    }
    if (!childGrades.length || childGrades.length > 6) {
      errors += setFieldError("childGrades", "Please pick your child’s grade.") ? 1 : 0;
    }
    if (!consent) errors += setFieldError("consent", "Please agree so we can contact you about the beta.") ? 1 : 0;

    var payload = {
      parentName: parentName,
      email: email,
      city: city,
      childGrades: childGrades,
      childrenCount: childrenCount,
      consent: true,
      website: website,
    };
    if (phone) payload.phone = phone;
    if (school) payload.school = school;

    return { ok: errors === 0, honeypot: Boolean(website), payload: payload };
  }

  function setFormEnabled(enabled) {
    form.querySelectorAll("input, button, select, textarea").forEach(function (el) {
      if (el.name === "website") return;
      el.disabled = !enabled;
    });
    if (submitBtn) {
      submitBtn.setAttribute("aria-disabled", enabled ? "false" : "true");
    }
  }

  function lockSuccess(message) {
    setStatus("ok", message);
    form.querySelectorAll("input, button").forEach(function (el) {
      if (el.type === "submit") {
        el.disabled = true;
        el.textContent = "Request received";
      } else if (el.name !== "website") {
        el.disabled = true;
      }
    });
  }

  function unlockSubmit() {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Request a beta place";
    }
  }

  function messageFromBody(body, fallback) {
    if (body && typeof body === "object") {
      if (body.error) return String(body.error);
      if (body.message) return String(body.message);
    }
    return fallback;
  }

  if (!api) {
    setFormEnabled(false);
    setStatus(
      "warn",
      "The beta interest form is not yet live. We have not opened submissions, so nothing you type here would be sent or stored. When the waitlist opens, this form will become active."
    );
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      setStatus(
        "warn",
        "The beta interest form is not yet live, so your details were not sent or stored. Please check back here once the waitlist is open."
      );
    });
    return;
  }

  setStatus("ok", OPEN_STATUS);

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var result = buildPayload();
    if (!result.ok) {
      setStatus("error", "Please check the highlighted fields and try again. Your details are still on this page.");
      var firstInvalid = form.querySelector('[data-invalid="true"] input, [data-invalid="true"] [type="checkbox"]');
      if (firstInvalid && typeof firstInvalid.focus === "function") firstInvalid.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending…";
    }
    setStatus("warn", "Sending your request…");

    fetch(api, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(result.payload),
    })
      .then(function (response) {
        var contentType = response.headers.get("content-type") || "";
        var parse = contentType.indexOf("application/json") !== -1 ? response.json() : response.text();
        return parse.then(function (body) {
          return { response: response, body: body };
        });
      })
      .then(function (resultHttp) {
        var status = resultHttp.response.status;
        var body = resultHttp.body;

        if (status === 202 || (resultHttp.response.ok && body && body.ok)) {
          // Use the website's success copy. The app may still return older
          // "we will email you" wording, which is not how invites are sent yet.
          lockSuccess(SUCCESS);
          return;
        }

        if (status === 400 && body && typeof body === "object" && body.field) {
          setFieldError(body.field, body.error || "Please check this field.");
          setStatus("error", "Please check the highlighted fields and try again. Your details are still on this page.");
          var fieldInput = form.querySelector('[data-field="' + body.field + '"] input');
          if (fieldInput && typeof fieldInput.focus === "function") fieldInput.focus();
          unlockSubmit();
          return;
        }

        if (status === 429) {
          setStatus("error", messageFromBody(body, "Too many requests. Please try again in a few minutes."));
          unlockSubmit();
          return;
        }

        if (status === 401 || status === 403 || status === 404 || status === 502 || status === 503 || status === 504) {
          setStatus("error", UNREACHABLE);
          unlockSubmit();
          return;
        }

        setStatus("error", messageFromBody(body, UNREACHABLE));
        unlockSubmit();
      })
      .catch(function () {
        setStatus("error", UNREACHABLE);
        unlockSubmit();
      });
  });
})();
