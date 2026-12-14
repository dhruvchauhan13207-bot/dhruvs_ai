(() => {
  "use strict";

  // ==========================================
  // DHRUVS_AI - FRONTEND SCRIPT
  // ==========================================

  const $ = (id) => document.getElementById(id);

  function on(id, event, callback) {
    const element = $(id);

    if (element) {
      element.addEventListener(event, callback);
    } else {
      console.warn(`Dhruvs_AI: HTML element #${id} not found.`);
    }
  }

  function setHidden(id, hidden) {
    const element = $(id);
    if (element) element.hidden = hidden;
  }

  function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  const form = $("chatForm");
  const input = $("userInput");
  const messages = $("messages");
  const welcome = $("welcome");
  const historyPanel = $("history");
  const toast = $("toast");
  const authForm = $("authForm");
  const authError = $("authError");
  const chatScroll = $("chatScroll");

  let token = localStorage.getItem("dhruvs_ai_token");
  let currentUser = null;
  let activeChatId = null;
  let activeMessages = [];

  let authMode = "login";
  let forgotStep = "request";
  let sending = false;
  let generatingImage = false;
  let currentMode = "default";
  let imageGenMode = false;
  let attachedImage = null;

  // ==========================================
  // NOTIFICATIONS
  // ==========================================

  function showToast(message) {
    if (!toast) {
      console.log(message);
      return;
    }

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
      toast.classList.remove("show");
    }, 2800);
  }

  // ==========================================
  // API CONNECTION
  // ==========================================

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (!(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      ...options,
      headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (
        response.status === 401 &&
        !url.includes("/api/auth/login") &&
        !url.includes("/api/auth/register")
      ) {
        logout(false);
      }

      throw new Error(
        data.error || `Request failed (${response.status})`
      );
    }

    return data;
  }

  // ==========================================
  // CHAT SCROLL
  // ==========================================

  function scrollDown() {
    if (chatScroll) {
      chatScroll.scrollTop = chatScroll.scrollHeight;
    }
  }

  // ==========================================
  // MENUS
  // ==========================================

  function closeMenus() {
    setHidden("plusMenu", true);
    setHidden("modelMenu", true);

    $("plusButton")?.setAttribute("aria-expanded", "false");
    $("modelPicker")?.setAttribute("aria-expanded", "false");
  }

  function openExploreModal() {
    closeMenus();
    closeSidebarOnMobile();
    setHidden("exploreModal", false);
    $("chatNav")?.classList.remove("active");
    $("exploreBtn")?.classList.add("active");
    $("closeExploreModal")?.focus();
  }

  function closeExploreModal() {
    setHidden("exploreModal", true);
    $("exploreBtn")?.classList.remove("active");
    $("chatNav")?.classList.add("active");
  }

  // ==========================================
  // AI MODES & IMAGE MODE
  // ==========================================

  function setMode(mode) {
    const allowed = new Set(["default", "coding", "learning", "writing"]);
    currentMode = allowed.has(mode) ? mode : "default";

    document.querySelectorAll(".mode-option").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.mode === currentMode
      );
    });

    document.querySelectorAll("[data-explore-mode].explore-tile").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.exploreMode === currentMode
      );
    });

    const labels = {
      default: "Dhruvs_AI",
      coding: "Coding mode",
      learning: "Learning mode",
      writing: "Writing mode"
    };

    const picker = $("modelPicker");
    const label = $("modelPickerLabel") || picker?.querySelector("span:nth-child(2)");

    if (label) {
      label.textContent = labels[currentMode];
    }

    setHidden("modelMenu", true);
    picker?.setAttribute("aria-expanded", "false");
  }

  function setImageGenMode(enabled) {
    imageGenMode = Boolean(enabled);

    if (imageGenMode && attachedImage) {
      clearAttachment();
    }

    setHidden("imageModeBar", !imageGenMode);

    if (input) {
      input.placeholder = imageGenMode
        ? "Describe the image you want to create…"
        : "Message Dhruvs_AI...";
    }
  }

  // ==========================================
  // SAFE TEXT & CODE FORMATTING
  // ==========================================

  function appendInlineSegments(parent, text) {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g;
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(
          document.createTextNode(text.slice(lastIndex, match.index))
        );
      }

      const tokenText = match[0];
      if (tokenText.startsWith("`") && tokenText.endsWith("`")) {
        const code = document.createElement("code");
        code.textContent = tokenText.slice(1, -1);
        parent.appendChild(code);
      } else if (tokenText.startsWith("**") && tokenText.endsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = tokenText.slice(2, -2);
        parent.appendChild(strong);
      }

      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function appendFormattedText(container, text) {
    const raw = String(text || "");
    const fenceRegex = /```(?:[a-zA-Z0-9_-]+)?\n?([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        const textPart = document.createElement("div");
        textPart.className = "message-text";
        appendInlineSegments(textPart, raw.slice(lastIndex, match.index));
        container.appendChild(textPart);
      }

      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = match[1].replace(/\n$/, "");
      pre.appendChild(code);
      container.appendChild(pre);

      lastIndex = fenceRegex.lastIndex;
    }

    if (lastIndex < raw.length) {
      const textPart = document.createElement("div");
      textPart.className = "message-text";
      appendInlineSegments(textPart, raw.slice(lastIndex));
      container.appendChild(textPart);
    }
  }

  // ==========================================
  // DISPLAY MESSAGES
  // ==========================================

  function addMessage(text, role, imageUrl = null) {
    if (!messages) {
      console.error("Messages container not found.");
      return null;
    }

    const row = document.createElement("article");
    row.className = `message ${role}`;

    if (role === "assistant") {
      const avatar = document.createElement("div");
      avatar.className = "bot-avatar";
      avatar.textContent = "✧";
      row.appendChild(avatar);
    }

    const bubble = document.createElement("div");
    bubble.className = "message-content";

    if (text) {
      appendFormattedText(bubble, text);
    }

    if (imageUrl) {
      const img = document.createElement("img");
      img.className = "chat-generated-image";
      img.src = imageUrl;
      img.alt = role === "user" ? "Uploaded image" : "AI generated image";
      img.loading = "lazy";
      bubble.appendChild(img);

      if (role === "assistant") {
        const link = document.createElement("a");
        link.className = "download-link";
        link.href = imageUrl;
        link.download = "Dhruvs_AI_Image.jpg";
        link.textContent = "↓ Download image";
        bubble.appendChild(link);
      }
    }

    row.appendChild(bubble);
    messages.appendChild(row);
    scrollDown();

    return row;
  }

  function renderMessages(items) {
    if (messages) {
      messages.innerHTML = "";
    }

    activeMessages = (items || []).map(item => ({
      role: item.role,
      text: item.text,
      imageUrl: item.imageUrl || null
    }));

    if (welcome) {
      welcome.hidden = activeMessages.length > 0;
    }

    activeMessages.forEach(item => {
      addMessage(item.text, item.role, item.imageUrl);
    });

    scrollDown();
  }

  // ==========================================
  // CHAT HISTORY
  // ==========================================

  async function loadHistory() {
    if (!token || !historyPanel) return;

    try {
      const data = await api("/api/chats");

      historyPanel.innerHTML = "";

      const chats = (data.chats || []).slice(0, 30);

      if (!chats.length) {
        const empty = document.createElement("p");
        empty.className = "history-empty";
        empty.textContent = "Your conversations will appear here.";
        historyPanel.appendChild(empty);
        return;
      }

      chats.forEach(chat => {
        const row = document.createElement("div");
        row.className = "history-row";

        const button = document.createElement("button");
        button.type = "button";
        button.className =
          "history-item" + (chat.id === activeChatId ? " active" : "");
        button.textContent = chat.title || "New conversation";
        button.title = chat.title || "New conversation";

        button.addEventListener("click", () => {
          openChat(chat.id);
        });

        const remove = document.createElement("button");
        remove.className = "history-delete";
        remove.type = "button";
        remove.textContent = "×";
        remove.title = "Delete conversation";
        remove.setAttribute("aria-label", "Delete conversation");

        remove.addEventListener("click", async event => {
          event.stopPropagation();

          if (!confirm("Delete this conversation?")) return;

          try {
            await api(
              `/api/chats/${encodeURIComponent(chat.id)}`,
              { method: "DELETE" }
            );

            if (activeChatId === chat.id) {
              newConversation();
            } else {
              await loadHistory();
            }

            showToast("Conversation deleted");
          } catch (error) {
            showToast(error.message);
          }
        });

        row.append(button, remove);
        historyPanel.appendChild(row);
      });
    } catch (error) {
      showToast(error.message);
    }
  }

  async function openChat(id) {
    try {
      const data = await api(`/api/chats/${encodeURIComponent(id)}`);

      activeChatId = data.chat.id;
      renderMessages(data.chat.messages || []);

      await loadHistory();
      closeSidebarOnMobile();
    } catch (error) {
      showToast(error.message);
    }
  }

  // ==========================================
  // SIDEBAR
  // ==========================================

  function syncSidebarAccessibility() {
    const sidebar = $("sidebar");
    if (!sidebar) return;

    const isMobile = window.innerWidth <= 650;
    const isCollapsedDesktop = !isMobile && sidebar.classList.contains("collapsed");
    const isClosedMobile = isMobile && !sidebar.classList.contains("open");

    sidebar.inert = isCollapsedDesktop || isClosedMobile;
    $("mobileMenu")?.setAttribute("aria-expanded", String(isMobile && sidebar.classList.contains("open")));
    $("openSidebar")?.setAttribute("aria-expanded", String(!isCollapsedDesktop));
    $("collapseSidebar")?.setAttribute("aria-expanded", String(!isCollapsedDesktop && !isClosedMobile));
  }

  function openSidebarOnMobile() {
    $("sidebar")?.classList.add("open");
    $("mobileBackdrop")?.classList.add("visible");
    syncSidebarAccessibility();
  }

  function closeSidebarOnMobile() {
    $("sidebar")?.classList.remove("open");
    $("mobileBackdrop")?.classList.remove("visible");
    syncSidebarAccessibility();
  }

  function setSidebarCollapsed(collapsed) {
    $("sidebar")?.classList.toggle("collapsed", collapsed);
    document.body.classList.toggle("sidebar-collapsed", collapsed);
    syncSidebarAccessibility();
  }

  // ==========================================
  // NEW CHAT
  // ==========================================

  function newConversation(refreshHistory = true) {
    activeChatId = null;

    renderMessages([]);

    if (input) {
      input.value = "";
      input.style.height = "auto";
    }

    clearAttachment();
    setImageGenMode(false);
    if (refreshHistory) {
      loadHistory();
    }
    closeSidebarOnMobile();

    input?.focus();
  }

  // ==========================================
  // LOGIN / REGISTER MODE
  // ==========================================

  function setForgotStep(step) {
    forgotStep = step === "verify" ? "verify" : "request";
    const verifying = forgotStep === "verify";

    setHidden("resetCodeStep", !verifying);
    setHidden("haveResetCodeBtn", verifying);
    setHidden("resendResetCodeBtn", !verifying);

    const codeInput = $("resetCode");
    const newPassInput = $("resetNewPassword");
    if (codeInput) codeInput.required = verifying;
    if (newPassInput) newPassInput.required = verifying;

    setText(
      "forgotSubmit",
      verifying ? "Reset password →" : "Send reset code →"
    );
  }

  function setAuthMode(mode) {
    authMode = mode;

    const forgot = mode === "forgot";
    const registering = mode === "register";

    setHidden("authTabs", forgot);
    setHidden("authForm", forgot);
    setHidden("forgotForm", !forgot);
    setHidden("forgotRow", registering || forgot);

    if (forgot) {
      setText("authTitle", "Reset your password");
      setText(
        "authSubtitle",
        "Enter your registered email to receive a 6-digit reset code."
      );
      setForgotStep("request");
      const currentEmail = $("authEmail")?.value.trim() || "";
      if (currentEmail && $("forgotEmail")) {
        $("forgotEmail").value = currentEmail;
      }
      setText("forgotError", "");
      setText("forgotInfo", "");
      setTimeout(() => $("forgotEmail")?.focus(), 0);
      return;
    }

    setText(
      "authTitle",
      registering ? "Create your account" : "Welcome back"
    );

    setText(
      "authSubtitle",
      registering
        ? "Join Dhruvs_AI and keep your chats in one place."
        : "Log in to continue your conversations."
    );

    setHidden("nameField", !registering);

    const name = $("authName");
    if (name) name.required = registering;

    const password = $("authPassword");
    if (password) {
      password.autocomplete = registering
        ? "new-password"
        : "current-password";
    }

    setText(
      "authSubmit",
      registering
        ? "Create account →"
        : "Log in to Dhruvs_AI →"
    );

    $("loginTab")?.classList.toggle("active", !registering);
    $("registerTab")?.classList.toggle("active", registering);

    if (authError) {
      authError.textContent = "";
    }
  }

  function togglePasswordVisibility(inputId, buttonId) {
    const field = $(inputId);
    const btn = $(buttonId);
    if (!field || !btn) return;
    const show = field.type === "password";
    field.type = show ? "text" : "password";
    btn.textContent = show ? "🙈" : "👁";
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    btn.title = show ? "Hide password" : "Show password";
  }

  async function requestPasswordReset() {
    const email = $("forgotEmail")?.value.trim() || "";
    const submit = $("forgotSubmit");
    const resendBtn = $("resendResetCodeBtn");

    setText("forgotError", "");
    setText("forgotInfo", "");
    if (submit) submit.disabled = true;
    if (resendBtn) resendBtn.disabled = true;

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Could not send reset code.");
      }

      setForgotStep("verify");
      setText(
        "forgotInfo",
        data.message || "Check your email inbox (or Spam folder) for the 6-digit code."
      );
      setTimeout(() => $("resetCode")?.focus(), 0);
    } catch (error) {
      setText("forgotError", error.message);
    } finally {
      if (submit) submit.disabled = false;
      if (resendBtn) resendBtn.disabled = false;
    }
  }

  async function submitPasswordReset() {
    const email = $("forgotEmail")?.value.trim() || "";
    const code = $("resetCode")?.value.trim() || "";
    const newPassword = $("resetNewPassword")?.value || "";
    const submit = $("forgotSubmit");

    setText("forgotError", "");
    setText("forgotInfo", "");
    if (submit) submit.disabled = true;

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code, newPassword })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || "Could not reset password.");
      }

      $("forgotForm")?.reset();
      setAuthMode("login");
      if ($("authEmail")) $("authEmail").value = email;
      if ($("authPassword")) $("authPassword").value = "";
      showToast("Password updated! Log in with your new password.");
      setTimeout(() => $("authPassword")?.focus(), 0);
    } catch (error) {
      setText("forgotError", error.message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  function showAuth() {
    setHidden("authOverlay", false);

    setTimeout(() => {
      $("authEmail")?.focus();
    }, 0);
  }

  function hideAuth() {
    setHidden("authOverlay", true);
  }

  // ==========================================
  // AUTHENTICATION
  // ==========================================

  async function authenticate() {
    if (!authForm) {
      showToast("Login form not found in HTML.");
      return;
    }

    const body = {
      name: $("authName")?.value.trim() || "",
      email: $("authEmail")?.value.trim() || "",
      password: $("authPassword")?.value || ""
    };

    const endpoint =
      authMode === "register"
        ? "/api/auth/register"
        : "/api/auth/login";

    const submit = $("authSubmit");
    if (submit) submit.disabled = true;
    if (authError) authError.textContent = "";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Could not authenticate.");
      }

      if (!data.token) {
        throw new Error("Server did not return a login token.");
      }

      token = data.token;
      localStorage.setItem("dhruvs_ai_token", token);

      currentUser = data.user || null;

      await afterLogin();

      authForm.reset();

      showToast(
        authMode === "register"
          ? "Account created successfully"
          : "Welcome back!"
      );
    } catch (error) {
      if (authError) {
        authError.textContent = error.message;
      } else {
        showToast(error.message);
      }
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async function afterLogin() {
    setText("profileName", currentUser?.name || "User");
    setText("profileEmail", currentUser?.email || "");
    setText(
      "profileAvatar",
      (currentUser?.name || "D").charAt(0).toUpperCase()
    );

    hideAuth();
    newConversation(false);
    await loadHistory();
  }

  // ==========================================
  // LOGOUT
  // ==========================================

  function logout(showMessage = true) {
    token = null;
    currentUser = null;
    activeChatId = null;

    localStorage.removeItem("dhruvs_ai_token");

    setText("profileName", "Guest");
    setText("profileEmail", "Sign in to save chats");
    setText("profileAvatar", "D");

    if (historyPanel) {
      historyPanel.innerHTML =
        '<p class="history-empty">Log in to see your conversations.</p>';
    }

    renderMessages([]);
    showAuth();

    if (showMessage) {
      showToast("You have logged out");
    }
  }

  // ==========================================
  // IMAGE GENERATION DETECTION
  // ==========================================

  function looksLikeImageRequest(text) {
    if (currentMode === "coding" || currentMode === "learning") {
      return false;
    }

    const normalized = String(text || "").trim();
    if (!normalized) return false;

    // Do not hijack coding, how-to, or informational questions
    if (/\b(how\s+(do|can|to|should)|what\s+is|why\s+does|explain|tutorial|example|code|html|css|javascript|python|react|svg|canvas|ascii|tag|element|component|slider|gallery|carousel|upload)\b/i.test(normalized)) {
      return false;
    }

    return /^(?:please\s+)?(?:can you\s+)?(?:create|generate|make|draw|paint|render|design)\s+(?:me\s+)?(?:an?\s+)?(?:ai\s+)?(?:[\w-]+\s+){0,4}(?:image|picture|photo|wallpaper|illustration|artwork|portrait|logo|poster|avatar)\b|\b(?:generate|create|draw)\s+(?:an?\s+)?(?:image|picture|photo|wallpaper|illustration|artwork|portrait|logo)\s+(?:of|showing|for)\b/i.test(normalized);
  }

  // ==========================================
  // IMAGE GENERATION
  // ==========================================

  async function generateImage(prompt, options = {}) {
    if (!token) {
      showAuth();
      return;
    }

    if (generatingImage) return;

    generatingImage = true;

    const style = options.style || $("chatImageStyle")?.value || "realistic";
    const aspectRatio = options.aspectRatio || $("chatImageRatio")?.value || "1:1";
    const userMessage = options.userMessage || prompt;

    const row = addMessage("Creating your image…", "assistant");
    const sendBtn = $("sendButton");
    if (sendBtn) sendBtn.disabled = true;

    try {
      const data = await api("/api/images/generate", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          style,
          aspectRatio,
          chatId: activeChatId,
          saveToChat: true,
          userMessage
        })
      });

      if (!data.imageUrl) {
        throw new Error("The image service did not return an image.");
      }

      activeChatId = data.chatId || activeChatId;

      row?.remove();

      addMessage("Your image is ready.", "assistant", data.imageUrl);

      activeMessages.push({
        role: "assistant",
        text: "Your image is ready.",
        imageUrl: data.imageUrl
      });

      setImageGenMode(false);
      await loadHistory();
    } catch (error) {
      row?.remove();

      addMessage(`Image generation failed: ${error.message}`, "assistant");
      showToast(error.message);
    } finally {
      generatingImage = false;
      if (sendBtn) sendBtn.disabled = false;
      input?.focus();
      scrollDown();
    }
  }

  // ==========================================
  // FILE ATTACHMENT & IMAGE PREPARATION
  // ==========================================

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected image."));
      reader.readAsDataURL(file);
    });
  }

  function compressImageIfNeeded(dataUrl, mimeType) {
    return new Promise((resolve) => {
      const needsResize = dataUrl.length > 750000 && mimeType !== "image/gif";
      if (!needsResize) {
        resolve({ dataUrl, mimeType });
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxSide = 1400;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const scale = maxSide / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({ dataUrl, mimeType });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let targetMime = mimeType === "image/png" ? "image/png" : "image/jpeg";
        let compressed = canvas.toDataURL(targetMime, 0.85);

        // PNG ignores quality parameter, so convert large PNGs to JPEG to ensure fast upload and DB persistence
        if (targetMime === "image/png" && compressed.length > 900000) {
          targetMime = "image/jpeg";
          compressed = canvas.toDataURL(targetMime, 0.85);
        }

        resolve(
          compressed.length < dataUrl.length
            ? { dataUrl: compressed, mimeType: targetMime }
            : { dataUrl, mimeType }
        );
      };
      img.onerror = () => resolve({ dataUrl, mimeType });
      img.src = dataUrl;
    });
  }

  function resolveImageMimeType(file) {
    let type = String(file?.type || "").trim().toLowerCase();
    if (type === "image/jpg") type = "image/jpeg";

    if (!type && file?.name) {
      const ext = file.name.split(".").pop()?.toLowerCase();
      const map = {
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        webp: "image/webp",
        gif: "image/gif"
      };
      type = map[ext] || "";
    }

    return type;
  }

  async function handleImageFile(file) {
    if (!file) return;

    const allowed = new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif"
    ]);

    const resolvedMime = resolveImageMimeType(file);
    if (!allowed.has(resolvedMime)) {
      showToast("Please choose a PNG, JPEG, WEBP, or GIF image.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showToast("Image is too large. Please select an image under 10 MB.");
      return;
    }

    try {
      const rawDataUrl = await readFileAsDataUrl(file);
      const prepared = await compressImageIfNeeded(rawDataUrl, resolvedMime);
      const commaIndex = prepared.dataUrl.indexOf(",");
      const base64Data = commaIndex >= 0 ? prepared.dataUrl.slice(commaIndex + 1) : "";

      if (!base64Data) {
        throw new Error("Could not process image.");
      }

      if (imageGenMode) {
        setImageGenMode(false);
      }

      attachedImage = {
        name: file.name || "image.png",
        mimeType: prepared.mimeType,
        data: base64Data,
        previewUrl: prepared.dataUrl
      };

      const thumb = $("attachmentThumb");
      if (thumb) thumb.src = prepared.dataUrl;

      setText("attachmentName", attachedImage.name);
      setHidden("attachmentPreview", false);

      const fileInput = $("imageFileInput");
      if (fileInput) fileInput.value = "";

      showToast("Image attached. Type a question or press Send.");
      input?.focus();
    } catch (error) {
      showToast(error.message || "Could not attach image.");
    }
  }

  function clearAttachment() {
    attachedImage = null;

    const fileInput = $("imageFileInput");
    const preview = $("attachmentPreview");
    const name = $("attachmentName");
    const thumb = $("attachmentThumb");

    if (fileInput) fileInput.value = "";
    if (thumb) thumb.removeAttribute("src");
    if (preview) preview.hidden = true;
    if (name) name.textContent = "";
  }

  // ==========================================
  // SEND CHAT MESSAGE
  // ==========================================

  async function sendMessage(text = input?.value) {
    const value = String(text || "").trim();

    if ((!value && !attachedImage) || sending || generatingImage) return;

    if (!token) {
      showAuth();
      return;
    }

    closeMenus();

    if (!attachedImage && (imageGenMode || looksLikeImageRequest(value))) {
      if (welcome) welcome.hidden = true;

      if (input) {
        input.value = "";
        input.style.height = "auto";
      }

      addMessage(value, "user");
      activeMessages.push({ role: "user", text: value });

      await generateImage(value, {
        style: $("chatImageStyle")?.value || "realistic",
        aspectRatio: $("chatImageRatio")?.value || "1:1",
        userMessage: value
      });
      return;
    }

    const pendingImage = attachedImage;
    const displayText = value || "Analyze this image";

    sending = true;

    if (welcome) welcome.hidden = true;

    addMessage(displayText, "user", pendingImage?.previewUrl || null);

    activeMessages.push({
      role: "user",
      text: displayText,
      imageUrl: pendingImage?.previewUrl || null
    });

    if (input) {
      input.value = "";
      input.style.height = "auto";
    }
    clearAttachment();

    const typing = document.createElement("div");
    typing.className = "typing";
    typing.textContent = "Dhruvs_AI is thinking…";
    messages?.appendChild(typing);

    const sendBtn = $("sendButton");
    if (sendBtn) sendBtn.disabled = true;

    scrollDown();

    try {
      const payload = {
        message: value,
        chatId: activeChatId,
        mode: currentMode
      };

      if (pendingImage) {
        payload.image = {
          data: pendingImage.data,
          mimeType: pendingImage.mimeType,
          name: pendingImage.name
        };
      }

      const data = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify(payload)
      });

      activeChatId = data.chatId || activeChatId;

      typing.remove();

      addMessage(data.reply, "assistant");

      activeMessages.push({
        role: "assistant",
        text: data.reply
      });

      await loadHistory();
    } catch (error) {
      typing.remove();
      addMessage(`Sorry, ${error.message}`, "assistant");
      showToast(error.message);
    } finally {
      sending = false;
      if (sendBtn) sendBtn.disabled = false;
      input?.focus();
      scrollDown();
    }
  }

  // ==========================================
  // EVENT LISTENERS
  // ==========================================

  on("removeAttachment", "click", clearAttachment);

  on("cancelImageMode", "click", () => {
    setImageGenMode(false);
    input?.focus();
  });

  on("imageFileInput", "change", () => {
    const file = $("imageFileInput")?.files?.[0];
    if (file) {
      handleImageFile(file);
    }
  });

  on("plusButton", "click", event => {
    event.stopPropagation();

    const menu = $("plusMenu");
    if (!menu) return;

    menu.hidden = !menu.hidden;
    setHidden("modelMenu", true);

    $("plusButton")?.setAttribute("aria-expanded", String(!menu.hidden));
    $("modelPicker")?.setAttribute("aria-expanded", "false");
  });

  on("modelPicker", "click", event => {
    event.stopPropagation();

    const menu = $("modelMenu");
    if (!menu) return;

    menu.hidden = !menu.hidden;
    setHidden("plusMenu", true);

    $("modelPicker")?.setAttribute("aria-expanded", String(!menu.hidden));
    $("plusButton")?.setAttribute("aria-expanded", "false");
  });

  document.addEventListener("click", event => {
    if (
      !event.target.closest(".plus-wrap") &&
      !event.target.closest(".model-picker-wrap")
    ) {
      closeMenus();
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeMenus();
      closeExploreModal();
      closeSidebarOnMobile();
    }
  });

  on("uploadImageButton", "click", () => {
    closeMenus();
    $("imageFileInput")?.click();
  });

  on("menuUploadImage", "click", () => {
    closeMenus();
    $("imageFileInput")?.click();
  });

  on("createImageButton", "click", () => {
    closeMenus();
    setImageGenMode(true);
    input?.focus();
    showToast("Image mode active — describe the image you want to create.");
  });

  on("menuCreateImage", "click", () => {
    closeMenus();
    setImageGenMode(true);
    input?.focus();
    showToast("Image mode active — describe the image you want to create.");
  });

  on("exploreToolsButton", "click", () => {
    openExploreModal();
  });

  on("closeExploreModal", "click", closeExploreModal);

  on("exploreModal", "click", event => {
    if (event.target === $("exploreModal")) {
      closeExploreModal();
    }
  });

  document.querySelectorAll("[data-explore-mode].explore-tile").forEach(button => {
    button.addEventListener("click", () => {
      setMode(button.dataset.exploreMode);
      closeExploreModal();
      showToast(`Switched to ${button.querySelector("strong")?.textContent || "mode"}`);
      input?.focus();
    });
  });

  on("exploreCreateImage", "click", () => {
    closeExploreModal();
    setImageGenMode(true);
    input?.focus();
    showToast("Image mode active — describe the image you want to create.");
  });

  on("exploreUploadImage", "click", () => {
    closeExploreModal();
    $("imageFileInput")?.click();
  });

  document.querySelectorAll(".explore-prompt-btn").forEach(button => {
    button.addEventListener("click", () => {
      setImageGenMode(false);
      setMode(button.dataset.exploreMode || "default");
      closeExploreModal();
      sendMessage(button.dataset.explorePrompt);
    });
  });

  document.querySelectorAll(".mode-option").forEach(button => {
    button.addEventListener("click", () => {
      setMode(button.dataset.mode);
      showToast(`Switched to ${button.querySelector("strong")?.textContent || "mode"}`);
    });
  });

  // SIDEBAR NAVIGATION & TOGGLES
  on("chatNav", "click", () => {
    closeExploreModal();
    $("chatNav")?.classList.add("active");
    closeSidebarOnMobile();
    input?.focus();
  });

  on("mobileMenu", "click", () => {
    if ($("sidebar")?.classList.contains("open")) {
      closeSidebarOnMobile();
    } else {
      openSidebarOnMobile();
    }
  });

  on("collapseSidebar", "click", () => {
    if (window.innerWidth <= 650) {
      closeSidebarOnMobile();
    } else {
      setSidebarCollapsed(true);
    }
  });

  on("mobileBackdrop", "click", closeSidebarOnMobile);

  on("openSidebar", "click", () => {
    setSidebarCollapsed(false);
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 650) {
      closeSidebarOnMobile();
    }
    syncSidebarAccessibility();
  });

  on("newChat", "click", () => newConversation(true));

  on("exploreBtn", "click", () => {
    openExploreModal();
  });

  // THEME SWITCH
  on("themeToggle", "click", () => {
    document.body.classList.toggle("light");

    localStorage.setItem(
      "dhruvs_ai_theme",
      document.body.classList.contains("light") ? "light" : "dark"
    );

    showToast(
      document.body.classList.contains("light")
        ? "Light appearance enabled"
        : "Dark appearance enabled"
    );
  });

  // LOGOUT
  on("logoutBtn", "click", () => {
    logout();
  });

  // CLEAR CHAT HISTORY
  on("clearChat", "click", async () => {
    if (!token) {
      showAuth();
      return;
    }

    if (
      !confirm("Delete all your saved conversations? This cannot be undone.")
    ) {
      return;
    }

    try {
      await api("/api/chats", { method: "DELETE" });

      newConversation();
      await loadHistory();

      showToast("All conversations deleted");
    } catch (error) {
      showToast(error.message);
    }
  });

  // AUTH FORM SUBMIT & TABS
  if (authForm) {
    authForm.addEventListener("submit", event => {
      event.preventDefault();
      authenticate();
    });
  }

  on("loginTab", "click", () => {
    setAuthMode("login");
  });

  on("registerTab", "click", () => {
    setAuthMode("register");
  });

  on("forgotPasswordBtn", "click", () => {
    setAuthMode("forgot");
  });

  on("backToLoginBtn", "click", () => {
    const email = $("forgotEmail")?.value.trim() || "";
    setAuthMode("login");
    if (email && $("authEmail")) {
      $("authEmail").value = email;
    }
  });

  on("haveResetCodeBtn", "click", () => {
    setText("forgotError", "");
    setText("forgotInfo", "Enter the 6-digit code from your email and choose a new password.");
    setForgotStep("verify");
    setTimeout(() => $("resetCode")?.focus(), 0);
  });

  on("resendResetCodeBtn", "click", () => {
    requestPasswordReset();
  });

  on("forgotForm", "submit", event => {
    event.preventDefault();
    if (forgotStep === "verify") {
      submitPasswordReset();
    } else {
      requestPasswordReset();
    }
  });

  on("toggleAuthPassword", "click", () => {
    togglePasswordVisibility("authPassword", "toggleAuthPassword");
  });

  on("toggleResetPassword", "click", () => {
    togglePasswordVisibility("resetNewPassword", "toggleResetPassword");
  });

  // CHAT FORM SUBMIT
  if (form) {
    form.addEventListener("submit", event => {
      event.preventDefault();
      sendMessage();
    });
  }

  // INPUT KEYBOARD, PASTE & AUTO-RESIZE
  if (input) {
    input.addEventListener("keydown", event => {
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing
      ) {
        event.preventDefault();
        form?.requestSubmit();
      }
    });

    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
    });

    input.addEventListener("paste", event => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            handleImageFile(file);
            break;
          }
        }
      }
    });
  }

  // SUGGESTION BUTTONS
  document.querySelectorAll(".suggestion").forEach(button => {
    button.addEventListener("click", () => {
      setImageGenMode(false);
      setMode(button.dataset.mode || "default");
      sendMessage(button.dataset.prompt);
    });
  });

  // DRAG & DROP IMAGE UPLOAD ON COMPOSER
  if (form) {
    ["dragenter", "dragover"].forEach(evt => {
      form.addEventListener(evt, event => {
        if (event.dataTransfer?.types?.includes("Files")) {
          event.preventDefault();
          form.classList.add("drag-over");
        }
      });
    });

    ["dragleave", "drop"].forEach(evt => {
      form.addEventListener(evt, () => {
        form.classList.remove("drag-over");
      });
    });

    form.addEventListener("drop", event => {
      const file = event.dataTransfer?.files?.[0];
      if (file && file.type.startsWith("image/")) {
        event.preventDefault();
        handleImageFile(file);
      }
    });
  }

  // LOAD SAVED THEME
  if (localStorage.getItem("dhruvs_ai_theme") === "light") {
    document.body.classList.add("light");
  }

  // ==========================================
  // APPLICATION INITIALIZATION
  // ==========================================

  async function init() {
    setAuthMode("login");
    setMode("default");
    syncSidebarAccessibility();

    if (!token) {
      showAuth();
      return;
    }

    try {
      const data = await api("/api/auth/me");
      currentUser = data.user;
      await afterLogin();
    } catch (error) {
      console.warn("Session expired:", error.message);
      logout(false);
    }
  }

  init();
})();
