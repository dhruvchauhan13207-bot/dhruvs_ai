
const form = document.getElementById('chatForm');
const input = document.getElementById('userInput');
const messages = document.getElementById('messages');
const welcome = document.getElementById('welcome');
const historyPanel = document.getElementById('history');
const toast = document.getElementById('toast');
const authOverlay = document.getElementById('authOverlay');
const authForm = document.getElementById('authForm');
const authError = document.getElementById('authError');

const chatScroll = document.getElementById('chatScroll');
const composerWrap = document.getElementById('composerWrap');
const imageGenerator = document.getElementById('imageGenerator');

let token = localStorage.getItem('dhruvs_ai_token');
let currentUser = null;
let activeChatId = null;
let activeMessages = [];
let authMode = 'login';
let sending = false;
let generatingImage = false;
let currentSection = 'chat';

// =====================================
// TOAST
// =====================================

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2600);
}

// =====================================
// API HELPER
// =====================================

function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return fetch(path, { ...options, headers }).then(async response => {
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (
        response.status === 401 &&
        path !== '/api/auth/login' &&
        path !== '/api/auth/register'
      ) {
        logout(false);
      }

      throw new Error(data.error || 'Something went wrong. Please try again.');
    }

    return data;
  });
}

// =====================================
// SECTION NAVIGATION
// =====================================

function showSection(section) {
  currentSection = section;

  const isChat = section === 'chat';

  chatScroll.hidden = !isChat;
  composerWrap.hidden = !isChat;
  imageGenerator.hidden = isChat;

  document.getElementById('chatNav').classList.toggle('active', isChat);
  document.getElementById('imageNav').classList.toggle('active', !isChat);

  document.getElementById('clearChat').hidden = !isChat;

  document.getElementById('sidebar').classList.remove('open');

  if (isChat) {
    input.focus();
  }
}

document.getElementById('chatNav').addEventListener('click', () => {
  showSection('chat');
});

document.getElementById('imageNav').addEventListener('click', () => {
  if (!token) {
    showAuth();
    return;
  }

  showSection('image');
});

// =====================================
// CHAT FUNCTIONS
// =====================================

function scrollDown() {
  const area = document.getElementById('chatScroll');
  area.scrollTop = area.scrollHeight;
}

function addMessage(text, role) {
  const row = document.createElement('div');
  row.className = `message ${role}`;

  if (role === 'assistant') {
    const avatar = document.createElement('div');
    avatar.className = 'bot-avatar';
    avatar.textContent = '✧';
    row.appendChild(avatar);
  }

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  bubble.textContent = text;

  row.appendChild(bubble);
  messages.appendChild(row);
}

function renderMessages(items) {
  messages.innerHTML = '';

  activeMessages = items.map(item => ({
    role: item.role,
    text: item.text
  }));

  welcome.hidden = activeMessages.length > 0;

  activeMessages.forEach(item => {
    addMessage(item.text, item.role);
  });

  scrollDown();
}

async function loadHistory() {
  try {
    const data = await api('/api/chats');

    historyPanel.innerHTML = '';

    if (!data.chats.length) {
      const empty = document.createElement('p');
      empty.className = 'history-empty';
      empty.textContent = 'Your conversations will appear here.';
      historyPanel.appendChild(empty);
      return;
    }

    data.chats.forEach(chat => {
      const wrap = document.createElement('div');
      wrap.className = 'history-row';

      const button = document.createElement('button');
      button.className = 'history-item';
      button.textContent = chat.title;
      button.title = chat.title;

      button.addEventListener('click', () => openChat(chat.id));

      wrap.appendChild(button);

      const remove = document.createElement('button');
      remove.className = 'history-delete';
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = 'Delete conversation';

      remove.addEventListener('click', async event => {
        event.stopPropagation();

        if (!confirm('Delete this conversation?')) return;

        try {
          await api(`/api/chats/${chat.id}`, {
            method: 'DELETE'
          });

          if (activeChatId === chat.id) {
            newConversation();
          }

          await loadHistory();
          showToast('Conversation deleted');

        } catch (error) {
          showToast(error.message);
        }
      });

      wrap.appendChild(remove);
      historyPanel.appendChild(wrap);
    });

  } catch (error) {
    showToast(error.message);
  }
}

async function openChat(id) {
  try {
    const data = await api(`/api/chats/${id}`);

    activeChatId = data.chat.id;
    renderMessages(data.chat.messages);
    showSection('chat');

  } catch (error) {
    showToast(error.message);
  }
}

function newConversation() {
  activeChatId = null;
  renderMessages([]);

  input.value = '';
  input.style.height = '30px';

  showSection('chat');
}

// =====================================
// AUTHENTICATION
// =====================================

function setAuthMode(mode) {
  authMode = mode;

  const registering = mode === 'register';

  document.getElementById('authTitle').textContent =
    registering ? 'Create your account' : 'Welcome back';

  document.getElementById('authSubtitle').textContent =
    registering
      ? 'Join Dhruvs_AI and keep your chats in one place.'
      : 'Log in to continue your conversations.';

  document.getElementById('nameField').hidden = !registering;

  document.getElementById('authName').required = registering;

  document.getElementById('authPassword').autocomplete =
    registering ? 'new-password' : 'current-password';

  document.getElementById('authSubmit').innerHTML =
    registering
      ? 'Create account <span>→</span>'
      : 'Log in to Dhruvs_AI <span>→</span>';

  document.getElementById('loginTab').classList.toggle('active', !registering);
  document.getElementById('registerTab').classList.toggle('active', registering);

  authError.textContent = '';
}

function showAuth() {
  authOverlay.hidden = false;
  document.getElementById('authEmail').focus();
}

function hideAuth() {
  authOverlay.hidden = true;
}

async function authenticate() {
  const body = {
    name: document.getElementById('authName').value.trim(),
    email: document.getElementById('authEmail').value.trim(),
    password: document.getElementById('authPassword').value
  };

  const endpoint =
    authMode === 'register'
      ? '/api/auth/register'
      : '/api/auth/login';

  const submit = document.getElementById('authSubmit');

  submit.disabled = true;
  authError.textContent = '';

  try {
    const data = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }).then(async response => {
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(result.error || 'Could not authenticate.');
      }

      return result;
    });

    token = data.token;

    localStorage.setItem('dhruvs_ai_token', token);

    currentUser = data.user;

    await afterLogin();

    authForm.reset();

    showToast(
      authMode === 'register'
        ? 'Account created successfully'
        : 'Welcome back!'
    );

  } catch (error) {
    authError.textContent = error.message;

  } finally {
    submit.disabled = false;
  }
}

async function afterLogin() {
  document.getElementById('profileName').textContent = currentUser.name;
  document.getElementById('profileEmail').textContent = currentUser.email;

  hideAuth();

  newConversation();

  await loadHistory();
}

function logout(showMessage = true) {
  token = null;
  currentUser = null;
  activeChatId = null;

  localStorage.removeItem('dhruvs_ai_token');

  document.getElementById('profileName').textContent = 'Guest';
  document.getElementById('profileEmail').textContent = 'Sign in to save chats';

  historyPanel.innerHTML =
    '<p class="history-empty">Log in to see your conversations.</p>';

  newConversation();

  showAuth();

  if (showMessage) {
    showToast('You have logged out');
  }
}

// =====================================
// SEND CHAT MESSAGE
// =====================================

async function sendMessage(text) {
  const value = (text ?? input.value).trim();

  if (!value || sending || !token) return;

  sending = true;

  welcome.hidden = true;

  addMessage(value, 'user');

  activeMessages.push({
    role: 'user',
    text: value
  });

  input.value = '';
  input.style.height = '30px';

  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.textContent = 'Dhruvs_AI is thinking…';

  messages.appendChild(typing);

  const sendButton = document.querySelector('.send-button');
  sendButton.disabled = true;

  scrollDown();

  try {
    const data = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: value,
        chatId: activeChatId
      })
    });

    activeChatId = data.chatId;

    typing.remove();

    addMessage(data.reply, 'assistant');

    activeMessages.push({
      role: 'assistant',
      text: data.reply
    });

    await loadHistory();

  } catch (error) {
    typing.remove();

    addMessage(`Sorry, ${error.message}`, 'assistant');

    showToast(error.message);

  } finally {
    sending = false;
    sendButton.disabled = false;
    input.focus();
    scrollDown();
  }
}

// =====================================
// AI IMAGE GENERATOR
// =====================================

const imagePrompt = document.getElementById('imagePrompt');
const imageStyle = document.getElementById('imageStyle');
const imageRatio = document.getElementById('imageRatio');

const generateImageBtn = document.getElementById('generateImageBtn');
const imageStatus = document.getElementById('imageStatus');
const generatedImageCard = document.getElementById('generatedImageCard');
const generatedImage = document.getElementById('generatedImage');
const downloadImageBtn = document.getElementById('downloadImageBtn');

generateImageBtn.addEventListener('click', generateImage);

async function generateImage() {
  const prompt = imagePrompt.value.trim();

  if (!prompt) {
    imageStatus.textContent = 'Please describe the image you want.';
    imagePrompt.focus();
    return;
  }

  if (generatingImage) return;

  if (!token) {
    showAuth();
    return;
  }

  generatingImage = true;

  generateImageBtn.disabled = true;
  generateImageBtn.textContent = 'Generating your image...';

  imageStatus.textContent = '✧ Creating your image. Please wait...';

  generatedImageCard.hidden = true;

  try {
    const data = await api('/api/images/generate', {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        style: imageStyle.value,
        aspectRatio: imageRatio.value
      })
    });

    if (!data.imageUrl) {
      throw new Error('The image service did not return an image.');
    }

    generatedImage.src = data.imageUrl;

    generatedImage.onload = () => {
      generatedImageCard.hidden = false;
      imageStatus.textContent = 'Your image is ready!';

      downloadImageBtn.href = data.imageUrl;

      if (data.imageUrl.startsWith('data:')) {
        downloadImageBtn.download = 'Dhruvs_AI_Image.png';
      }
    };

    generatedImage.onerror = () => {
      imageStatus.textContent = 'Could not load the generated image.';
      showToast('Image loading failed.');
    };

  } catch (error) {
    imageStatus.textContent = error.message;
    showToast(error.message);

  } finally {
    generatingImage = false;
    generateImageBtn.disabled = false;
    generateImageBtn.innerHTML = '<span>✧</span> Generate Image';
  }
}

// =====================================
// EVENT LISTENERS
// =====================================

authForm.addEventListener('submit', event => {
  event.preventDefault();
  authenticate();
});

document.getElementById('loginTab').addEventListener('click', () => {
  setAuthMode('login');
});

document.getElementById('registerTab').addEventListener('click', () => {
  setAuthMode('register');
});

form.addEventListener('submit', event => {
  event.preventDefault();
  sendMessage();
});

input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

input.addEventListener('input', () => {
  input.style.height = '30px';
  input.style.height = Math.min(input.scrollHeight, 140) + 'px';
});

document.querySelectorAll('.suggestion').forEach(button => {
  button.addEventListener('click', () => {
    sendMessage(button.dataset.prompt);
  });
});

document.getElementById('newChat').addEventListener('click', newConversation);

document.getElementById('clearChat').addEventListener('click', async () => {
  if (!token) return showAuth();

  if (!confirm('Delete all your saved conversations? This cannot be undone.')) {
    return;
  }

  try {
    await api('/api/chats', {
      method: 'DELETE'
    });

    newConversation();

    await loadHistory();

    showToast('All conversations deleted');

  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById('themeToggle').addEventListener('click', () => {
  document.body.classList.toggle('light');

  showToast(
    document.body.classList.contains('light')
      ? 'Light appearance enabled'
      : 'Dark appearance enabled'
  );
});

document.getElementById('mobileMenu').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

document.getElementById('exploreBtn').addEventListener('click', () => {
  showToast('More AI tools are coming soon');
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  logout();
});

// =====================================
// APPLICATION INITIALIZATION
// =====================================

(async function init() {
  setAuthMode('login');

  showSection('chat');

  if (!token) {
    showAuth();
    return;
  }

  try {
    const data = await api('/api/auth/me');

    currentUser = data.user;

    await afterLogin();

  } catch {
    logout(false);
  }
})();
