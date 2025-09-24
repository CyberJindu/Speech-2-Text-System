// API Configuration
const ASSEMBLYAI_API_KEY = 'bdd9892decaf478a904987cfe12551ad';
const ASSEMBLYAI_BASE_URL = 'https://api.assemblyai.com/v2';

// DOM elements
const startBtn = document.getElementById('start-btn');
const stopBtn = document.getElementById('stop-btn');
const clearBtn = document.getElementById('clear-btn');
const languageSelect = document.getElementById('language-select');
const recordingIndicator = document.getElementById('recording-indicator');
const chatContainer = document.querySelector('.chat-container');
const modeBtns = document.querySelectorAll('.mode-btn');
const realtimeInput = document.getElementById('realtime-input');
const uploadInput = document.getElementById('upload-input');
const audioFileInput = document.getElementById('audio-file');
const browseBtn = document.getElementById('browse-btn');
const transcribeBtn = document.getElementById('transcribe-btn');
const fileName = document.getElementById('file-name');
const uploadClearBtn = document.getElementById('upload-clear-btn');

// Speech recognition
let recognition = null;
let isListening = false;
let currentAudioFile = null;

// Retry function for network requests
async function fetchWithRetry(url, options, maxRetries = 3, baseDelay = 2000) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout
            
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            
            clearTimeout(timeoutId);
            
            if (response.ok) {
                return response;
            }
            
            // If it's a server error (5xx) or rate limit (429), retry
            if (response.status >= 500 || response.status === 429) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            // For client errors (4xx), don't retry
            return response;
            
        } catch (error) {
            console.log(`Attempt ${attempt} failed:`, error.message);
            
            if (attempt === maxRetries) {
                throw error;
            }
            
            // Exponential backoff
            const delay = baseDelay * Math.pow(2, attempt - 1);
            addMessage(`Network issue detected. Retrying in ${delay/1000} seconds... (${attempt}/${maxRetries})`, 'bot');
            
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

// Initialize the application
function initApp() {
    checkBrowserSupport();
    setupEventListeners();
    addMessage('Welcome to Flexodio! Choose a mode to get started.', 'bot');
}

// Check for browser support
function checkBrowserSupport() {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        addMessage('Your browser does not support speech recognition. Please try Chrome or Edge.', 'bot');
        startBtn.disabled = true;
        return false;
    }
    return true;
}

// Setup event listeners
function setupEventListeners() {
    // Mode switching
    modeBtns.forEach(btn => {
        btn.addEventListener('click', () => switchMode(btn.dataset.mode));
    });

    // Real-time controls
    startBtn.addEventListener('click', startListening);
    stopBtn.addEventListener('click', stopListening);
    clearBtn.addEventListener('click', clearChat);
    languageSelect.addEventListener('change', handleLanguageChange);

    // Upload controls
    browseBtn.addEventListener('click', () => audioFileInput.click());
    audioFileInput.addEventListener('change', handleFileSelect);
    transcribeBtn.addEventListener('click', transcribeAudioFile);
    uploadClearBtn.addEventListener('click', clearUpload);
}

// Switch between real-time and upload modes
function switchMode(mode) {
    modeBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    if (mode === 'realtime') {
        realtimeInput.style.display = 'block';
        uploadInput.style.display = 'none';
        if (isListening) stopListening();
    } else {
        realtimeInput.style.display = 'none';
        uploadInput.style.display = 'block';
        if (isListening) stopListening();
    }
}

// Initialize speech recognition
function initSpeechRecognition() {
    if (!checkBrowserSupport()) return;
    
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognition = new SpeechRecognition();
    
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = languageSelect.value;
    
    recognition.onstart = () => {
        isListening = true;
        startBtn.disabled = true;
        stopBtn.disabled = false;
        recordingIndicator.style.display = 'flex';
        addMessage('Flexodio is now listening...', 'bot');
    };
    
    recognition.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';
        
        for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
                finalTranscript += transcript;
            } else {
                interimTranscript += transcript;
            }
        }
        
        updateLastUserMessage(interimTranscript, finalTranscript);
    };
    
    recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        addMessage(`Error: ${event.error}`, 'bot');
        stopListening();
    };
    
    recognition.onend = () => {
        stopListening();
    };
}

// Start listening
function startListening() {
    if (!recognition) {
        initSpeechRecognition();
    }
    
    try {
        recognition.lang = languageSelect.value;
        recognition.start();
    } catch (error) {
        console.error('Error starting speech recognition:', error);
        addMessage('Error starting speech recognition. Please try again.', 'bot');
    }
}

// Stop listening
function stopListening() {
    if (recognition && isListening) {
        recognition.stop();
        isListening = false;
        startBtn.disabled = false;
        stopBtn.disabled = true;
        recordingIndicator.style.display = 'none';
        addMessage('Flexodio has stopped listening.', 'bot');
    }
}

// Handle language change
function handleLanguageChange() {
    if (recognition && isListening) {
        recognition.stop();
        setTimeout(() => {
            recognition.lang = languageSelect.value;
            recognition.start();
        }, 100);
    }
}

// Handle file selection
function handleFileSelect(event) {
    const file = event.target.files[0];
    if (file) {
        // Validate audio file
        if (!file.type.startsWith('audio/')) {
            addMessage('Please select an audio file (MP3, WAV, M4A, etc.)', 'bot');
            clearUpload();
            return;
        }
        
        // Check file size (AssemblyAI free tier limit: ~5MB)
        if (file.size > 5 * 1024 * 1024) {
            addMessage('File too large. Please select an audio file smaller than 5MB.', 'bot');
            clearUpload();
            return;
        }
        
        currentAudioFile = file;
        fileName.textContent = `${file.name} (${formatFileSize(file.size)})`;
        transcribeBtn.disabled = false;
        
        addMessage(`Selected file: ${file.name} (${formatFileSize(file.size)})`, 'bot');
    }
}

// Transcribe audio file using AssemblyAI
async function transcribeAudioFile() {
    if (!currentAudioFile) {
        addMessage('Please select an audio file first.', 'bot');
        return;
    }

    addMessage('Uploading and transcribing audio file...', 'bot');
    transcribeBtn.disabled = true;
    browseBtn.disabled = true;
    transcribeBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';

    try {
        // Step 1: Upload audio file to AssemblyAI with retry
        console.log('Uploading file:', currentAudioFile.name, currentAudioFile.type, currentAudioFile.size);
        
        const uploadResponse = await fetchWithRetry(`${ASSEMBLYAI_BASE_URL}/upload`, {
            method: 'POST',
            body: currentAudioFile,
            headers: {
                'Authorization': ASSEMBLYAI_API_KEY
                // Let browser set Content-Type for FormData
            }
        }, 3, 2000); // 3 retries, 2 second base delay

        console.log('Upload response status:', uploadResponse.status);
        
        if (!uploadResponse.ok) {
            let errorDetails = `Upload failed: ${uploadResponse.status} ${uploadResponse.statusText}`;
            
            // Try to get more error details
            try {
                const errorData = await uploadResponse.json();
                errorDetails += ` - ${JSON.stringify(errorData)}`;
            } catch (e) {
                // If we can't parse JSON, use the status text
            }
            
            throw new Error(errorDetails);
        }

        const uploadData = await uploadResponse.json();
        console.log('Upload successful:', uploadData);
        
        if (!uploadData.upload_url) {
            throw new Error('No upload URL received from AssemblyAI');
        }
        
        // Step 2: Start transcription with retry
        const transcriptPayload = {
            audio_url: uploadData.upload_url,
            language_code: languageSelect.value.split('-')[0] // Convert en-US to en
        };
        
        console.log('Starting transcription with:', transcriptPayload);
        
        const transcriptResponse = await fetchWithRetry(`${ASSEMBLYAI_BASE_URL}/transcript`, {
            method: 'POST',
            headers: {
                'Authorization': ASSEMBLYAI_API_KEY,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(transcriptPayload)
        }, 3, 2000); // 3 retries, 2 second base delay

        console.log('Transcription response status:', transcriptResponse.status);
        
        if (!transcriptResponse.ok) {
            let errorDetails = `Transcription request failed: ${transcriptResponse.status} ${transcriptResponse.statusText}`;
            
            try {
                const errorData = await transcriptResponse.json();
                errorDetails += ` - ${JSON.stringify(errorData)}`;
            } catch (e) {
                // If we can't parse JSON, use the status text
            }
            
            throw new Error(errorDetails);
        }

        const transcriptData = await transcriptResponse.json();
        console.log('Transcription started:', transcriptData);
        
        // Step 3: Poll for results (polling already has built-in retry)
        addMessage('Transcription in progress... This may take a few moments.', 'bot');
        const transcriptionResult = await pollTranscriptionResult(transcriptData.id);
        
        if (transcriptionResult) {
            addMessage(transcriptionResult, 'user', true);
            addMessage('Transcription completed successfully!', 'bot');
        } else {
            addMessage('Transcription completed but no text was returned.', 'bot');
        }

    } catch (error) {
        console.error('Transcription error:', error);
        
        // More specific error messages
        if (error.name === 'AbortError') {
            addMessage('Request timeout. The server took too long to respond.', 'bot');
        } else if (error.message.includes('Failed to fetch') || error.message.includes('Connection reset')) {
            addMessage('Network connection failed after multiple retries. Please check your internet connection and try again.', 'bot');
        } else if (error.message.includes('422')) {
            addMessage('The audio file may be corrupted, in an unsupported format, or too large.', 'bot');
        } else if (error.message.includes('401')) {
            addMessage('API authentication failed. Please check your API key.', 'bot');
        } else if (error.message.includes('413')) {
            addMessage('File too large. Please try a smaller audio file.', 'bot');
        } else {
            addMessage(`Transcription failed: ${error.message}`, 'bot');
        }
    } finally {
        transcribeBtn.disabled = false;
        browseBtn.disabled = false;
        transcribeBtn.innerHTML = '<i class="fas fa-wave-square"></i> Transcribe File';
    }
}

// Poll for transcription results with improved error handling
async function pollTranscriptionResult(transcriptId) {
    return new Promise((resolve, reject) => {
        const maxPollingTime = 300000; // 5 minutes max
        const startTime = Date.now();
        let pollCount = 0;
        
        const checkInterval = setInterval(async () => {
            pollCount++;
            
            // Check if we've exceeded maximum polling time
            if (Date.now() - startTime > maxPollingTime) {
                clearInterval(checkInterval);
                reject(new Error('Transcription timeout: Process took too long'));
                return;
            }
            
            try {
                const response = await fetchWithRetry(
                    `${ASSEMBLYAI_BASE_URL}/transcript/${transcriptId}`, 
                    {
                        headers: {
                            'Authorization': ASSEMBLYAI_API_KEY
                        }
                    },
                    2, // Fewer retries for polling
                    1000 // Shorter delay for polling
                );

                if (!response.ok) {
                    throw new Error(`Status check failed: ${response.statusText}`);
                }

                const data = await response.json();
                console.log(`Polling status (attempt ${pollCount}):`, data.status);

                if (data.status === 'completed') {
                    clearInterval(checkInterval);
                    resolve(data.text);
                } else if (data.status === 'error') {
                    clearInterval(checkInterval);
                    reject(new Error(data.error || 'Transcription failed'));
                }
                // If still processing, continue polling
                
            } catch (error) {
                console.error(`Polling attempt ${pollCount} failed:`, error);
                
                // After multiple polling failures, give up
                if (pollCount >= 20) { // ~1 minute of failed polling
                    clearInterval(checkInterval);
                    reject(new Error('Too many polling failures. Please try again.'));
                }
            }
        }, 3000); // Check every 3 seconds
    });
}

// Format file size
function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Clear upload section
function clearUpload() {
    audioFileInput.value = '';
    currentAudioFile = null;
    fileName.textContent = 'No file selected';
    transcribeBtn.disabled = true;
}

// Update the last user message
function updateLastUserMessage(interim, final) {
    let lastUserMessage = document.querySelector('.user-message:last-child');
    
    if (!lastUserMessage || final) {
        if (final.trim()) {
            addMessage(final, 'user', true);
        }
        return;
    }
    
    const messageContent = lastUserMessage.querySelector('.message-content p');
    if (messageContent) {
        messageContent.textContent = interim || 'Speak now...';
    }
}

// Add message to chat
function addMessage(text, sender, isFinal = false) {
    if (!text.trim() && sender === 'user') return;
    
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${sender}-message`;
    
    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.innerHTML = `<p>${text}</p>`;
    
    const timestampDiv = document.createElement('div');
    timestampDiv.className = 'timestamp';
    timestampDiv.textContent = getCurrentTime();
    
    messageDiv.appendChild(contentDiv);
    messageDiv.appendChild(timestampDiv);
    
    if (sender === 'user' && isFinal) {
        const confidence = Math.random() * 0.5 + 0.5;
        const confidenceBar = document.createElement('div');
        confidenceBar.className = 'confidence-bar';
        confidenceBar.innerHTML = `<div class="confidence-level" style="width: ${confidence * 100}%"></div>`;
        messageDiv.appendChild(confidenceBar);
    }
    
    chatContainer.appendChild(messageDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// Clear chat
function clearChat() {
    chatContainer.innerHTML = '';
    addMessage('Chat cleared. Choose a mode to get started.', 'bot');
}

// Get current time
function getCurrentTime() {
    const now = new Date();
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Initialize when page loads
window.addEventListener('load', initApp);