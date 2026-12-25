const field = id => document.getElementById(id);

// System integrations are opt-in, even when the original Islet is installed.

field("continue").addEventListener("click", async () => {
  field("continue").disabled = true;
  try {
    await window.welcome.finish({ login: field("login").checked, notifications: field("notifications").checked, hooks: field("hooks").checked });
  } catch (e) {
    field("status").textContent = `Não foi possível iniciar o Pulse. ${e.message}`;
    field("continue").disabled = false;
  }
});
