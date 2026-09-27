(() => {
  let activeDialog = null;

  function openDialog({
    kind,
    title,
    message,
    defaultValue = "",
    placeholder = "",
  }) {
    if (activeDialog) activeDialog.close(kind === "prompt" ? null : false);

    const modal = document.createElement("div");
    modal.className = `app-dialog app-dialog-${kind}`;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="app-dialog-backdrop"></div>
      <section class="app-dialog-card">
        <div class="app-dialog-icon">${kind === "confirm" ? "?" : kind === "prompt" ? "#" : "!"}</div>
        <div class="app-dialog-kicker">${kind === "confirm" ? "CONFIRM ACTION" : kind === "prompt" ? "INPUT REQUIRED" : "NOTICE"}</div>
        <h2 class="app-dialog-title"></h2>
        <p class="app-dialog-message"></p>
        <input class="app-dialog-input" type="text" autocomplete="off" />
        <div class="app-dialog-actions">
          <button class="btn btn-light border app-dialog-cancel" type="button">ยกเลิก</button>
          <button class="btn btn-primary app-dialog-submit" type="button">ตกลง</button>
        </div>
      </section>`;

    const titleElement = modal.querySelector(".app-dialog-title");
    const messageElement = modal.querySelector(".app-dialog-message");
    const input = modal.querySelector(".app-dialog-input");
    const cancelButton = modal.querySelector(".app-dialog-cancel");
    const submitButton = modal.querySelector(".app-dialog-submit");
    titleElement.textContent = title;
    messageElement.textContent = message;
    input.value = defaultValue;
    input.placeholder = placeholder;
    input.hidden = kind !== "prompt";
    cancelButton.hidden = kind === "alert";
    submitButton.textContent = kind === "confirm" ? "ยืนยัน" : "ตกลง";
    submitButton.className = `btn ${kind === "confirm" ? "btn-danger" : "btn-primary"} app-dialog-submit`;

    let settled = false;
    let resolveResult;
    const promise = new Promise((resolve) => {
      resolveResult = resolve;
    });
    const close = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", handleKeydown);
      modal.remove();
      activeDialog = null;
      resolveResult(result);
    };
    const handleKeydown = (event) => {
      if (event.key === "Escape")
        close(
          kind === "prompt" ? null : kind === "confirm" ? false : undefined,
        );
      if (event.key === "Enter" && kind === "prompt") close(input.value);
    };
    activeDialog = { close };
    cancelButton.addEventListener("click", () =>
      close(kind === "prompt" ? null : false),
    );
    submitButton.addEventListener("click", () =>
      close(kind === "prompt" ? input.value : true),
    );
    modal
      .querySelector(".app-dialog-backdrop")
      .addEventListener("click", () => close(kind === "prompt" ? null : false));
    document.addEventListener("keydown", handleKeydown);
    document.body.appendChild(modal);
    (kind === "prompt" ? input : submitButton).focus();
    return promise;
  }

  window.appDialog = {
    alert(message, title = "แจ้งเตือน") {
      return openDialog({ kind: "alert", title, message });
    },
    confirm(message, title = "ยืนยันการทำรายการ") {
      return openDialog({ kind: "confirm", title, message });
    },
    prompt(message, defaultValue = "", title = "กรอกข้อมูล", placeholder = "") {
      return openDialog({
        kind: "prompt",
        title,
        message,
        defaultValue,
        placeholder,
      });
    },
  };
})();
