// =====================================
// JUVIRU CAFÉ - PRACTICE WALLET (pay.html)
// Stands in for the GCash / Maya app while payments run in practice mode. One tap on "Pay" tells the server the order is paid;
// the café page notices by itself (it keeps asking "paid yet?"). No real money moves.
// =====================================
(function () {
  "use strict";
  const API = "api/index.php";
  const $ = id => document.getElementById(id);
  const token = new URLSearchParams(location.search).get("t") || "";
  let csrf = "";
  let info = null;

  const money = n => "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  async function call(method, route, body, query) {
    const params = new URLSearchParams(Object.assign({ r: route }, query || {}));
    const options = { method, credentials: "same-origin", headers: {} };
    if (method !== "GET") {
      options.headers["Content-Type"] = "application/json";
      options.headers["X-CSRF-Token"] = csrf;
      options.body = JSON.stringify(body || {});
    }
    let response;
    try {
      response = await fetch(API + "?" + params, options);
    } catch {
      return { ok: false, error: "Cannot reach the café server. Please check your connection." };
    }
    let data = null;
    try { data = await response.json(); } catch { /* not JSON */ }
    if (!data) return { ok: false, error: "The server sent an unexpected reply." };
    if (data.csrf) csrf = data.csrf;
    return data;
  }

  function show(which) {
    ["walletReady", "walletPaid", "walletProblem"].forEach(id => { $(id).hidden = id !== which; });
    $("wallet").dataset.state = which;
  }

  function problem(title, text) {
    $("walletProblemTitle").textContent = title;
    $("walletProblemText").textContent = text;
    show("walletProblem");
  }

  function goBackLink(number) {
    const url = "index.html" + (number ? "?pay=" + encodeURIComponent(number) : "");
    $("walletBack").href = url;
    $("walletCancel").href = url;
    $("walletProblemBack").href = url;
    return url;
  }

  // When this phone also opened the café page (the customer tapped "GCash" on this phone), go back there by themselves.
  function backToCafeSoon(url) {
    let mine = false;
    try { mine = localStorage.getItem("juviruPayFlow") === token; } catch { /* ignore */ }
    if (!mine) return;
    try { localStorage.removeItem("juviruPayFlow"); } catch { /* ignore */ }
    $("walletBackNote").textContent = "Taking you back to Juviru Café…";
    setTimeout(() => { location.replace(url); }, 1800);
  }

  // Tell the café tab "I think it is paid". The café tab never believes this by itself: it only uses it to ask the
  // server right now instead of at its next 3-second check (the server is the one that says "paid").
  function tellCafeTab() {
    try { localStorage.setItem("juviruPayDone", token + ":" + Date.now()); } catch { /* private mode: the café tab's own check still finds it */ }
    try { const channel = new BroadcastChannel("juviru-pay"); channel.postMessage({ token, at: Date.now() }); channel.close(); } catch { /* old browser */ }
  }

  // This tab was opened by the café page ("Can't scan the QR code?"): close it. If the browser refuses, say what to do instead.
  function closeThisTab() {
    if (!window.opener) return false;
    $("walletBackNote").textContent = "Payment received. Closing this tab and taking you back to Juviru Café…";
    setTimeout(() => {
      try { window.close(); } catch { /* handled below */ }
      setTimeout(() => {                                   // still here: the browser did not allow it
        $("walletBackNote").textContent = "Payment received. You can close this tab and go back to Juviru Café.";
      }, 500);
    }, 1200);
    return true;
  }

  function showPaid(number, amount, justPaid) {
    $("walletPaidAmount").textContent = money(amount);
    $("walletPaidOrder").textContent = "#" + number;
    show("walletPaid");
    const url = goBackLink(number);
    if (justPaid) tellCafeTab();
    let mine = false;
    try { mine = localStorage.getItem("juviruPayFlow") === token; } catch { /* ignore */ }
    if (mine) backToCafeSoon(url);                        // the same phone that started the payment goes back by itself
    else if (justPaid) closeThisTab();                    // the "new tab" flow on a computer closes itself
  }

  async function start() {
    if (!/^[a-f0-9]{24}$/.test(token)) { problem("This link doesn't work", "The payment link is not complete. Go back to Juviru Café and start the payment again."); return; }

    await call("GET", "session");                                      // gives this phone a session + the anti-forgery token
    info = await call("GET", "pay/info", null, { t: token });
    if (!info.ok) { problem("This link doesn't work", info.error || "Go back to Juviru Café and start the payment again."); return; }

    $("walletApp").textContent = info.appName;
    $("wallet").dataset.app = info.app;
    document.title = "Pay with " + info.appName + " | Juviru Café";
    goBackLink(info.number);

    if (info.state === "paid") { showPaid(info.number, info.amount, false); return; }
    if (info.state === "cancelled") { problem("Order cancelled", "This order was cancelled (it was not paid in time), so it can't be paid any more. Please place a new order."); return; }
    if (info.state === "expired") { problem("This link has expired", "Go back to Juviru Café and choose your app again to get a new one."); return; }

    $("walletAmount").textContent = money(info.amount);
    $("walletOrder").textContent = "#" + info.number;
    $("walletPay").textContent = "Pay " + money(info.amount);
    show("walletReady");
  }

  $("walletPay").addEventListener("click", async () => {
    const button = $("walletPay");
    $("walletError").textContent = "";
    button.disabled = true;
    button.textContent = "Processing…";
    const reply = await call("POST", "pay/demo-confirm", { t: token });
    if (reply.ok) {
      // Ask the server again before saying "successful": the screen only shows what the database says.
      const check = await call("GET", "pay/info", null, { t: token });
      if (check.ok && check.state === "paid") { showPaid(info.number, info.amount, true); return; }
      button.disabled = false;
      button.textContent = "Pay " + money(info.amount);
      $("walletError").textContent = "We could not confirm the payment yet. Please wait a moment and try again.";
      return;
    }
    button.disabled = false;
    button.textContent = "Pay " + money(info.amount);
    $("walletError").textContent = reply.error || "Something went wrong. Please try again.";
  });

  start();
})();
