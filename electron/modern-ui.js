// Script for modern-ui.html (the standalone desktop monitor window). Kept in its own
// file so the page's Content-Security-Policy can block inline scripts.
// Check if running in Electron
const isElectron = typeof window !== 'undefined' && window.electronAPI;

// Variables for session tracking
let monitoring = false;
let sessionStartTime = null;
let currentInterval = null;
let breakInterval = null;

// Update current time
function updateCurrentTime() {
  const now = new Date();
  document.getElementById('currentTime').textContent = now.toLocaleTimeString();
}

// Update session time
function updateSessionTime() {
  if (sessionStartTime) {
    const elapsed = Date.now() - sessionStartTime;
    const hours = Math.floor(elapsed / 3600000);
    const minutes = Math.floor((elapsed % 3600000) / 60000);
    const seconds = Math.floor((elapsed % 60000) / 1000);
    document.getElementById('sessionTime').textContent = `Session: ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
}

// Start monitoring
function startMonitoring() {
  monitoring = true;
  sessionStartTime = Date.now();
  const monitoringBadge = document.getElementById('monitoringBadge');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  
  monitoringBadge.style.background = '#22c55e';
  monitoringBadge.style.color = '#ffffff';
  monitoringBadge.textContent = 'Active';
  startBtn.innerHTML = '⏹️ Stop Monitoring';
  pauseBtn.disabled = false;
  pauseBtn.style.opacity = '1';
  
  // Start intervals
  currentInterval = setInterval(() => {
    updateSessionTime();
    updateStats();
  }, 1000);
  
  showNotification('Monitoring Started', 'Your productivity is being tracked.');
}

// Pause monitoring
function pauseMonitoring() {
  monitoring = false;
  const monitoringBadge = document.getElementById('monitoringBadge');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  
  monitoringBadge.style.background = '#f59e0b';
  monitoringBadge.style.color = '#ffffff';
  monitoringBadge.textContent = 'Paused';
  startBtn.innerHTML = '▶️ Resume Monitoring';
  pauseBtn.innerHTML = '⏸️ Paused';
  
  if (currentInterval) {
    clearInterval(currentInterval);
    currentInterval = null;
  }
  
  showNotification('Monitoring Paused', 'Click Start to resume.');
}

// Stop monitoring
function stopMonitoring() {
  monitoring = false;
  sessionStartTime = null;
  const monitoringBadge = document.getElementById('monitoringBadge');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  
  monitoringBadge.style.background = '#f3f4f6';
  monitoringBadge.style.color = '#6b7280';
  monitoringBadge.textContent = 'Not Monitoring';
  startBtn.innerHTML = '▶️ Start Monitoring';
  pauseBtn.innerHTML = '⏸️ Pause';
  pauseBtn.disabled = true;
  pauseBtn.style.opacity = '0.5';
  document.getElementById('sessionTime').textContent = '00:00:00';
  
  if (currentInterval) {
    clearInterval(currentInterval);
    currentInterval = null;
  }
  
  resetStats();
  showNotification('Monitoring Stopped', 'Session data has been saved.');
}

// Update statistics
function updateStats() {
  if (isElectron && window.electronAPI) {
    try {
      // Get real data from Electron
      window.electronAPI.getProductivityData().then(data => {
        setScores(data.productivityScore, data.focusLevel);
      }).catch(error => console.error('Failed to load productivity data:', error));
    } catch (error) {
      console.error('Failed to load productivity data:', error);
    }
  } else {
    updateStatsFallback();
  }
}

// Fallback statistics update
function updateStatsFallback() {
  const elapsed = sessionStartTime ? Date.now() - sessionStartTime : 0;
  const minutes = Math.floor(elapsed / 60000);
  
  const productivityScore = Math.min(75 + Math.floor(minutes / 2), 95);
  const focusLevel = Math.min(60 + Math.floor(minutes / 3), 90);
  
  setScores(productivityScore, focusLevel);

  const hours = Math.floor(elapsed / 3600000);
  const mins = Math.floor((elapsed % 3600000) / 60000);
  document.getElementById('activeTime').textContent = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
}

// Reset statistics
// Show the Productivity and Focus Level percentages calculated by the
// Electron main process (calculateSessionScores in main.js)
function setScores(productivityScore, focusLevel) {
  setPercent('productivityScore', 'productivityBar', productivityScore);
  setPercent('focusLevel', 'focusBar', focusLevel);
}

function setPercent(labelId, barId, value) {
  if (typeof value !== 'number' || isNaN(value)) return;
  const percent = Math.round(value) + '%';
  const label = document.getElementById(labelId);
  const bar = document.getElementById(barId);
  if (label) label.textContent = percent;
  if (bar) bar.style.width = percent;
}

function resetStats() {
  setScores(0, 0);
  document.getElementById('activeTime').textContent = '00:00';
  document.getElementById('idleTime').textContent = '00:00';
}

// Show notification
function showNotification(title, message) {
  const notification = document.getElementById('notification');
  document.getElementById('notificationTitle').textContent = title;
  document.getElementById('notificationMessage').textContent = message;
  notification.style.display = 'block';
  setTimeout(() => {
    notification.style.display = 'none';
  }, 4000);
}

// Authentication status handling
function updateAuthStatus(authData) {
  const authCard = document.querySelector('.auth-card');
  const authIcon = document.querySelector('.auth-icon');
  const authStatus = document.getElementById('authStatus');
  const authUser = document.getElementById('authUser');
  const loginBtn = document.getElementById('loginBtn');
  const startBtn = document.getElementById('startBtn');

  if (authData.authenticated && authData.user) {
    authCard.style.borderColor = 'rgba(34, 197, 94, 0.2)';
    authCard.style.backgroundColor = 'rgba(34, 197, 94, 0.05)';
    authIcon.innerHTML = '✅';
    authIcon.style.background = 'rgba(34, 197, 94, 0.1)';
    authIcon.style.color = '#22c55e';
    authStatus.textContent = 'Authenticated';
    authUser.textContent = authData.user.email || 'Ready to start monitoring your productivity';
    loginBtn.innerHTML = '🏢 Open Dashboard';
    startBtn.disabled = false;
    showNotification('Authentication Success', 'You can now start monitoring.');
  } else {
    authCard.style.borderColor = 'rgba(251, 146, 60, 0.2)';
    authCard.style.backgroundColor = 'rgba(251, 146, 60, 0.05)';
    authIcon.innerHTML = '⚠️';
    authIcon.style.background = 'rgba(251, 146, 60, 0.1)';
    authIcon.style.color = '#ea580c';
    authStatus.textContent = 'Not Authenticated';
    authUser.textContent = 'Please login to start monitoring your productivity';
    loginBtn.innerHTML = '🌐 Open Web App to Login';
    startBtn.disabled = true;
  }
}

// Handle monitoring status changes
function updateMonitoringStatus(statusData) {
  const monitoringBadge = document.getElementById('monitoringBadge');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');

  if (statusData.isMonitoring) {
    monitoringBadge.style.background = '#22c55e';
    monitoringBadge.style.color = '#ffffff';
    monitoringBadge.textContent = 'Active';
    startBtn.innerHTML = '⏹️ Stop Monitoring';
    startBtn.className = 'btn btn-primary btn-lg';
    pauseBtn.innerHTML = '⏸️ Pause';
    pauseBtn.disabled = false;
    pauseBtn.style.opacity = '1';
    
    if (statusData.startTime) {
      sessionStartTime = new Date(statusData.startTime).getTime();
    }
    
    // Start real-time stats updates
    if (statsInterval) {
      clearInterval(statsInterval);
    }
    statsInterval = setInterval(updateRealTimeStats, 1000);
  } else {
    monitoringBadge.style.background = '#f3f4f6';
    monitoringBadge.style.color = '#6b7280';
    monitoringBadge.textContent = 'Not Monitoring';
    startBtn.innerHTML = '▶️ Start Monitoring';
    startBtn.className = 'btn btn-primary btn-lg';
    pauseBtn.innerHTML = '⏸️ Pause';
    pauseBtn.disabled = true;
    pauseBtn.style.opacity = '0.5';
    sessionStartTime = null;
    
    // Stop real-time stats updates
    if (statsInterval) {
      clearInterval(statsInterval);
      statsInterval = null;
    }
  }
}

// Handle stats updates
function updateStatsDisplay(statsData) {
  // Update global last activity time
  if (statsData.lastActivity !== undefined) {
    window.lastActivityTime = statsData.lastActivity;
  }
  
  if (statsData.sessionDuration !== undefined) {
    const hours = Math.floor(statsData.sessionDuration / 3600000);
    const minutes = Math.floor((statsData.sessionDuration % 3600000) / 60000);
    const seconds = Math.floor((statsData.sessionDuration % 60000) / 1000);
    document.getElementById('sessionTime').textContent = 
      `Session: ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  
  if (statsData.activeTime !== undefined) {
    const hours = Math.floor(statsData.activeTime / 3600000);
    const minutes = Math.floor((statsData.activeTime % 3600000) / 60000);
    const seconds = Math.floor((statsData.activeTime % 60000) / 1000);
    document.getElementById('activeTime').textContent = 
      `Active: ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    
    // Update active time in performance card
    const activeTimeDisplay = document.getElementById('performanceActiveTime');
    if (activeTimeDisplay) {
      activeTimeDisplay.textContent = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    }
  }
  
  if (statsData.idleTime !== undefined) {
    const minutes = Math.floor(statsData.idleTime / 60000);
    const seconds = Math.floor((statsData.idleTime % 60000) / 1000);
    document.getElementById('idleTime').textContent = 
      `Idle: ${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    
    // Update idle time in performance card
    const idleTimeDisplay = document.getElementById('performanceIdleTime');
    if (idleTimeDisplay) {
      idleTimeDisplay.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
  }
  
  // Scores are calculated once in the main process
  setScores(statsData.productivityScore, statsData.focusLevel);
}

// Handle idle time updates
function handleIdleTimeUpdate(idleData) {
  const minutes = Math.floor(idleData.idleTime / 60000);
  const seconds = Math.floor((idleData.idleTime % 60000) / 1000);
  document.getElementById('idleTime').textContent = 
    `Idle: ${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

// Handle idle alerts
function showIdleAlert(notification) {
  showNotification('Idle Alert', notification.message);
}

// Event Listeners
document.getElementById('startBtn').addEventListener('click', () => {
  const startBtn = document.getElementById('startBtn');
  const isCurrentlyMonitoring = startBtn.innerHTML.includes('Stop');
  
  if (isElectron) {
    if (isCurrentlyMonitoring) {
      window.electronAPI.stopMonitoring();
    } else {
      window.electronAPI.startMonitoring();
    }
  } else {
    if (isCurrentlyMonitoring) {
      stopMonitoring();
    } else {
      startMonitoring();
    }
  }
});

document.getElementById('pauseBtn').addEventListener('click', () => {
  if (isElectron) {
    window.electronAPI.pauseMonitoring();
  } else {
    pauseMonitoring();
  }
});


document.getElementById('screenshotBtn').addEventListener('click', async () => {
  if (isElectron) {
    try {
      const feedback = document.getElementById('screenshotFeedback');
      document.getElementById('feedbackTitle').textContent = 'Taking Screenshot';
      document.getElementById('feedbackMessage').textContent = 'Please wait...';
      feedback.style.display = 'block';
      
      const result = await window.electronAPI.takeScreenshotNow();
      if (result?.success) {
        document.getElementById('feedbackTitle').textContent = 'Success!';
        document.getElementById('feedbackMessage').textContent = 'Screenshot captured successfully';
        document.getElementById('progressBar').style.width = '100%';
        
        const currentCount = parseInt(document.getElementById('screenshotCount').textContent) || 0;
        document.getElementById('screenshotCount').textContent = (currentCount + 1).toString();
        
        setTimeout(() => {
          feedback.style.display = 'none';
          document.getElementById('progressBar').style.width = '0%';
        }, 3000);
      }
    } catch (error) {
      document.getElementById('feedbackTitle').textContent = 'Error';
      document.getElementById('feedbackMessage').textContent = 'Failed to capture screenshot';
      setTimeout(() => {
        document.getElementById('screenshotFeedback').style.display = 'none';
      }, 3000);
    }
  } else {
    showNotification('Screenshot', 'Feature only available in desktop app');
  }
});

document.getElementById('loginBtn').addEventListener('click', () => {
  if (isElectron) {
    window.electronAPI.openWebApp();
  } else {
    window.open('http://localhost:3000/auth/sign-in', '_blank');
  }
});

document.getElementById('openWebAppBtn').addEventListener('click', () => {
  if (isElectron) {
    window.electronAPI.openWebApp();
  } else {
    window.open('http://localhost:3000', '_blank');
  }
});

document.getElementById('showTimerBtn').addEventListener('click', () => {
  if (isElectron) {
    window.electronAPI.showTimerOverlay();
  } else {
    showNotification('Timer', 'Timer overlay only available in desktop app');
  }
});

document.getElementById('exportDataBtn').addEventListener('click', () => {
  if (isElectron) {
    window.electronAPI.exportData();
    showNotification('Export', 'Session data exported successfully');
  } else {
    showNotification('Export', 'Export only available in desktop app');
  }
});

document.getElementById('clearNotificationsBtn').addEventListener('click', () => {
  clearAllNotifications();
});

// Listen for Electron events
if (isElectron && window.electronAPI) {
  window.electronAPI.onAuthStateChanged((authData) => {
    updateAuthStatus(authData);
  });

  window.electronAPI.onMonitoringStatusChanged((statusData) => {
    updateMonitoringStatus(statusData);
  });

  // Paused from this window or from the web app
  window.electronAPI.onMonitoringStopped((data) => {
    if (data?.status !== 'paused') return;
    pauseMonitoring();
    if (statsInterval) {
      clearInterval(statsInterval);
      statsInterval = null;
    }
  });

  window.electronAPI.onStatsUpdated((statsData) => {
    updateStatsDisplay(statsData);
  });

  window.electronAPI.onIdleTimeUpdate((idleData) => {
    handleIdleTimeUpdate(idleData);
  });

  window.electronAPI.onShowIdleAlert((notification) => {
    showIdleAlert(notification);
  });

  window.electronAPI.onTaskStatsUpdated((stats) => {
    updateTaskStats(stats);
  });

  window.electronAPI.onNotificationReceived((notification) => {
    addNotificationToList(notification);
  });

  window.electronAPI.onNotificationsCleared(() => {
    notifications = [];
    renderNotifications();
    updateNotificationBadge();
  });
}

// Initialize
updateCurrentTime();
setInterval(updateCurrentTime, 1000);
resetStats();

// Start real-time stats update interval
let statsInterval = null;

// Real-time stats update function
function updateRealTimeStats() {
  if (isElectron && window.electronAPI && sessionStartTime) {
    const now = Date.now();
    const sessionDuration = now - sessionStartTime;
    const lastActivity = window.lastActivityTime || now;
    const idleTime = now - lastActivity;
    const activeTime = Math.max(0, sessionDuration - idleTime);
    
    // Update session time
    const hours = Math.floor(sessionDuration / 3600000);
    const minutes = Math.floor((sessionDuration % 3600000) / 60000);
    const seconds = Math.floor((sessionDuration % 60000) / 1000);
    document.getElementById('sessionTime').textContent = 
      `Session: ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    
    // Update active time (in control card)
    const activeHours = Math.floor(activeTime / 3600000);
    const activeMinutes = Math.floor((activeTime % 3600000) / 60000);
    const activeSeconds = Math.floor((activeTime % 60000) / 1000);
    document.getElementById('activeTime').textContent = 
      `Active: ${activeHours.toString().padStart(2, '0')}:${activeMinutes.toString().padStart(2, '0')}:${activeSeconds.toString().padStart(2, '0')}`;
    
    // Update active time in performance card
    const activeTimeDisplay = document.getElementById('performanceActiveTime');
    if (activeTimeDisplay) {
      activeTimeDisplay.textContent = `${activeHours.toString().padStart(2, '0')}:${activeMinutes.toString().padStart(2, '0')}`;
    }
    
    // Update idle time
    const idleMinutes = Math.floor(idleTime / 60000);
    const idleSeconds = Math.floor((idleTime % 60000) / 1000);
    document.getElementById('idleTime').textContent = 
      `Idle: ${idleMinutes.toString().padStart(2, '0')}:${idleSeconds.toString().padStart(2, '0')}`;
    
    // Update idle time in performance card
    const idleTimeDisplay = document.getElementById('performanceIdleTime');
    if (idleTimeDisplay) {
      idleTimeDisplay.textContent = `${idleMinutes.toString().padStart(2, '0')}:${idleSeconds.toString().padStart(2, '0')}`;
    }
    // Productivity and Focus Level come from the main process via updateStats()
  }
}

// Task Stats Management
let taskStats = {
  received: 0,
  pending: 0,
  completed: 0
};

let notifications = [];

function updateTaskStats(stats) {
  if (stats) {
    taskStats = { ...taskStats, ...stats };
  }
  
  document.getElementById('receivedTasks').textContent = taskStats.received || 0;
  document.getElementById('pendingTasks').textContent = taskStats.pending || 0;
  document.getElementById('completedTasks').textContent = taskStats.completed || 0;
}

function addNotificationToList(notification) {
  notifications.unshift(notification);
  if (notifications.length > 10) {
    notifications = notifications.slice(0, 10);
  }
  
  renderNotifications();
  updateNotificationBadge();
}

function renderNotifications() {
  const notificationsList = document.getElementById('notificationsList');
  
  if (notifications.length === 0) {
    notificationsList.innerHTML = `
      <div style="text-align: center; padding: 20px; color: #737373; font-size: 14px;">
        No notifications
      </div>
    `;
    return;
  }
  
  // Title and message come from the server (task titles, leave types typed by other
  // users), so they are set as text and can never run as HTML in this window
  const textDiv = (style, text) => {
    const div = document.createElement('div');
    div.style.cssText = style;
    div.textContent = text == null ? '' : String(text);
    return div;
  };

  notificationsList.replaceChildren(...notifications.map(notification => {
    const item = document.createElement('div');
    item.style.cssText = 'padding: 12px; border-bottom: 1px solid #f3f4f6; display: flex; align-items: flex-start; gap: 8px;';
    item.appendChild(textDiv('font-size: 16px; margin-top: 2px;', getNotificationIcon(notification.type)));

    const content = document.createElement('div');
    content.style.cssText = 'flex: 1;';
    content.appendChild(textDiv('font-size: 13px; font-weight: 500; color: #171717; margin-bottom: 2px;', notification.title || 'Notification'));
    content.appendChild(textDiv('font-size: 12px; color: #737373; line-height: 1.4;', notification.message));
    content.appendChild(textDiv('font-size: 11px; color: #9ca3af; margin-top: 4px;', getTimeAgo(notification.timestamp)));
    item.appendChild(content);
    return item;
  }));
}

function getNotificationIcon(type) {
  const icons = {
    task: '📋',
    break: '☕',
    meeting: '🤝',
    idle: '😴',
    late: '⏰',
    early: '🚶',
    custom: '📢',
    system: '⚙️',
    productivity: '📊',
    focus: '🎯'
  };
  return icons[type] || '📢';
}

function getTimeAgo(timestamp) {
  const now = new Date();
  const time = new Date(timestamp);
  const diff = now - time;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

function updateNotificationBadge() {
  const badge = document.getElementById('notificationBadge');
  badge.textContent = notifications.length;
  badge.style.display = notifications.length > 0 ? 'inline' : 'none';
}

function clearAllNotifications() {
  if (isElectron && window.electronAPI) {
    window.electronAPI.clearAllNotifications();
  }
  notifications = [];
  renderNotifications();
  updateNotificationBadge();
  showNotification('Notifications Cleared', 'All notifications have been removed.');
}

// Real API functions
async function loadTaskStats() {
  if (isElectron && window.electronAPI) {
    try {
      const stats = await window.electronAPI.getTaskStats();
      updateTaskStats(stats);
    } catch (error) {
      console.error('Failed to load task stats:', error);
      // Fallback to mock data if API fails
      updateTaskStats({ received: 0, pending: 0, completed: 0 });
    }
  } else {
    // Fallback for non-electron environment
    updateTaskStats({ received: 0, pending: 0, completed: 0 });
  }
}

async function loadNotifications() {
  if (isElectron && window.electronAPI) {
    try {
      const apiNotifications = await window.electronAPI.getNotifications();
      notifications = apiNotifications || [];
      renderNotifications();
      updateNotificationBadge();
    } catch (error) {
      console.error('Failed to load notifications:', error);
      notifications = [];
      renderNotifications();
      updateNotificationBadge();
    }
  } else {
    // Fallback for non-electron environment
    notifications = [];
    renderNotifications();
    updateNotificationBadge();
  }
}

// Initialize task stats and notifications
updateTaskStats();
renderNotifications();
updateNotificationBadge();

// Load real data after initialization
setTimeout(async () => {
  await loadTaskStats();
  await loadNotifications();
}, 2000);

// Periodically refresh data
setInterval(async () => {
  await loadTaskStats();
  await loadNotifications();
}, 60000); // Every minute

// Show welcome message
setTimeout(() => {
  showNotification('Welcome!', 'AuctusHR is ready to use.');
}, 1000);
