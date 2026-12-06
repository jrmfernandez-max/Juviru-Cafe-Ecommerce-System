// =====================================
// JUVIRU CAFÉ - LOGIN PAGE (login.html)
// ONE login for customers, staff (admin) and couriers.
// We never ask "which kind of user are you?". The account decides:
//   admin username        -> Dashboard
//   staff username        -> Staff page (orders + couriers)
//   courier username      -> Courier page
//   email address         -> Customer (back to the website)
// Passwords are now checked ON THE SERVER (api/routes/auth.php), never in this file.
// (needs shared.js loaded first)
// =====================================

(function initLogin() {
  const card = $("#loginCard");
  const tabs = $("#authTabs");
  const loginForm = $("#loginForm");
  const signupForm = $("#signupForm");
  const loginError = $("#loginError");
  const signupError = $("#signupError");

  const params = new URLSearchParams(location.search);
  const next = ["checkout", "orders"].includes(params.get("next")) ? params.get("next") : "";

  // "returning visitor" flag: decides which tab opens first when someone arrives from checkout
  const KNOWN_KEY = "juviruKnownVisitor";
  const rememberVisitor = () => { try { localStorage.setItem(KNOWN_KEY, "1"); } catch { /* private mode */ } };
  const readVisitor = () => { try { return localStorage.getItem(KNOWN_KEY) === "1"; } catch { return false; } };
  const MIN_PASSWORD = (Store.config && Store.config.minPassword) || 8;

  // ---------- where to go after signing in ----------

  function destinationFor(role) {
    if (role !== "customer") return homeFor(role);          // staff ignore "next"
    if (next === "checkout") return PAGES.home + "?checkout=1";
    if (next === "orders") return PAGES.home + "?orders=1";
    return PAGES.home;
  }

  function finishLogin(form, role) {
    const button = $("button[type=submit]", form);
    button.disabled = true;
    button.classList.add("loading");
    button.textContent = "Signing in";
    card.classList.add("leaving");
    setTimeout(() => location.replace(destinationFor(role)), 550);
    // if the browser somehow stays on this page, don't leave a dead "Signing in" button behind
    setTimeout(() => { button.disabled = false; button.classList.remove("loading"); button.textContent = form === loginForm ? "Sign In" : "Create account"; card.classList.remove("leaving"); }, 6000);
  }

  // ---------- already signed in on this tab? ----------

  const ROLE_LABELS = { admin: "Admin", staff: "Staff", courier: "Courier", customer: "Customer" };
  const CONTINUE_LABELS = {
    admin: "Open dashboard →",
    staff: "Open staff page →",
    courier: "Open courier page →",
    customer: "Back to the website →"
  };

  function showSession() {
    const session = getSession();
    $("#sessionBanner").hidden = !session;
    if (!session) return;

    $("#sessionName").textContent = session.name;
    $("#sessionRole").textContent = "· " + ROLE_LABELS[session.role];
    const link = $("#sessionContinue");
    link.href = homeFor(session.role);
    link.textContent = CONTINUE_LABELS[session.role];
  }

  $("#sessionSignOut").addEventListener("click", async () => {
    await signOut();
    showSession();
  });

  showSession();

  // ---------- tabs ----------

  function setTab(tab, focus = true) {
    const signup = tab === "signup";

    tabs.dataset.active = tab;
    $$("button[data-tab]", tabs).forEach(button => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;        // arrow keys move between tabs (see below)
    });

    loginForm.hidden = signup;
    signupForm.hidden = !signup;
    loginError.textContent = "";
    signupError.textContent = "";

    $("#loginTitle").textContent = signup ? "Create your account." : "Welcome back.";
    $("#loginLede").textContent = next === "checkout"
      ? "Almost there. Sign in or create an account to finish your order. Your bag is saved."
      : signup
        ? "Customer accounts are free. Staff and couriers are added by the café."
        : "Sign in to order, manage the café or deliver.";

    // don't pop the phone keyboard open when the page first loads
    if (focus) $(signup ? "#signupName" : "#username").focus({ preventScroll: true });
  }

  tabs.addEventListener("click", event => {
    const button = event.target.closest("[data-tab]");
    if (button) setTab(button.dataset.tab);
  });

  // Left / Right arrow switch between "Sign in" and "Create account" (standard tab keyboard behaviour)
  tabs.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tabs.dataset.active === "signin" ? "signup" : "signin";
    setTab(next, false);
    $(`button[data-tab="${next}"]`, tabs).focus();
  });

  // ---------- show / hide password ----------

  $$("[data-toggle-pass]").forEach(toggle =>
    toggle.addEventListener("click", () => {
      const input = document.getElementById(toggle.dataset.togglePass);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.textContent = show ? "Hide" : "Show";
      toggle.setAttribute("aria-pressed", String(show));
      toggle.setAttribute("aria-label", (show ? "Hide " : "Show ") + (input.id === "signupPassword2" ? "repeated password" : "password"));
    })
  );

  // ---------- helpers ----------

  function showError(box, message) {
    box.textContent = message;
    card.classList.remove("shake");
    void card.offsetWidth;          // restart the shake animation
    card.classList.add("shake");
  }

  // "Caps Lock is on" hint under the password box (a very common reason for "wrong password")
  $$("input[type=password], .password-wrap input").forEach(input => {
    const note = $("#capsNote");
    const check = event => { if (note && event.getModifierState) note.hidden = !event.getModifierState("CapsLock"); };
    input.addEventListener("keyup", check);
    input.addEventListener("blur", () => { if (note) note.hidden = true; });
  });

  // ---------- sign in ----------

  // While a request is running the button is disabled, so a double-click can't send it twice.
  function setBusy(form, busy, label) {
    const button = $("button[type=submit]", form);
    button.disabled = busy;
    button.classList.toggle("loading", busy);
    if (label) button.textContent = label;
  }

  loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    const identifier = $("#username").value.trim();
    const password = $("#password").value;

    if (!identifier || !password) {
      showError(loginError, "Please enter your email or username and your password.");
      return;
    }

    setBusy(loginForm, true);

    try {
      const user = await signIn(identifier, password);
      loginError.textContent = "";
      rememberVisitor();
      finishLogin(loginForm, user.role);
    } catch (error) {
      // Wrong password, locked account (too many tries), no connection... the server's message says which.
      setBusy(loginForm, false);
      showError(loginError, error.message);
      $("#password").value = "";
      $("#password").focus();
    }
  });

  // ---------- create account (customers) ----------

  signupForm.addEventListener("submit", async event => {
    event.preventDefault();

    const name = $("#signupName").value.trim();
    const email = $("#signupEmail").value.trim().toLowerCase();
    const password = $("#signupPassword").value;
    const again = $("#signupPassword2").value;

    // The server checks all of this again. These checks just save a trip.
    if (name.length < 2) {
      showError(signupError, "Please enter your name.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showError(signupError, "Please enter a valid email address.");
      return;
    }

    if (password.length < MIN_PASSWORD) {
      showError(signupError, `Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }

    if (password !== again) {
      showError(signupError, "The two passwords are not the same.");
      $("#signupPassword2").focus();
      return;
    }

    setBusy(signupForm, true);

    try {
      await signUp(name, email, password);
      rememberVisitor();
      finishLogin(signupForm, "customer");
    } catch (error) {
      setBusy(signupForm, false);
      showError(signupError, error.message);
    }
  });

  // ---------- start ----------

  // New visitors finishing a checkout most likely need an account; returning ones sign in.
  const knownVisitor = readVisitor();
  const wantsSignup = params.get("tab") === "signup" || (next === "checkout" && !knownVisitor);
  setTab(wantsSignup ? "signup" : "signin", false);

  if (params.has("expired")) {
    loginError.textContent = "You were signed out. Please sign in again.";
  }
})();
