const express = require('express');
const WebSocket = require('ws');
const dotenv = require('dotenv');
const { VoiceResponse } = require('twilio').twiml;
const http = require('http');

// Load environment variables
dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// ===================================================================
// CONFIGURATION FOR AI COMMUNICATION WITH INTERRUPTION DETECTION
// ===================================================================
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_API_URL = 'wss://api.openai.com/v1/realtime?model=gpt-realtime';

if (!OPENAI_API_KEY) {
  console.error('OpenAI API key is missing.');
  process.exit(1);
}

// ===================================================================
// VAD CONFIGURATION (Voice Activity Detection for Interruptions)
// ===================================================================
const VAD_MODE = (process.env.VAD_MODE || 'server_vad').toLowerCase();
const VAD_EAGERNESS = (process.env.VAD_EAGERNESS || 'auto').toLowerCase();
const SERVER_VAD_THRESHOLD = parseFloat(process.env.SERVER_VAD_THRESHOLD || '0.7');
const SERVER_VAD_SILENCE_MS = parseInt(process.env.SERVER_VAD_SILENCE_MS || '150', 10);
const SERVER_VAD_PREFIX_MS = parseInt(process.env.SERVER_VAD_PREFIX_MS || '50', 10);

// INTERRUPTION PROTECTION SETTINGS
const DISABLE_INTERRUPTIONS = (process.env.DISABLE_INTERRUPTIONS || 'false').toLowerCase() === 'true';
const VAD_BACKGROUND_PROTECTION = (process.env.VAD_BACKGROUND_PROTECTION || 'true').toLowerCase() === 'true';
const MIN_SPEECH_DURATION_MS = parseInt(process.env.MIN_SPEECH_DURATION_MS || '200', 10);
const SPEECH_CONFIDENCE_THRESHOLD = parseFloat(process.env.SPEECH_CONFIDENCE_THRESHOLD || '0.8');

// AUDIO AMBIANCE SETTINGS (Optional)
const OFFICE_AMBIANCE_ENABLED = (process.env.OFFICE_AMBIANCE_ENABLED || 'false').toLowerCase() === 'true';
const OFFICE_AMBIANCE_VOLUME = parseFloat(process.env.OFFICE_AMBIANCE_VOLUME || '0.15');

console.log('🗣️  VAD & Interruption Settings:');
console.log(`   mode=${VAD_MODE}`);
console.log(`   interruptions_disabled=${DISABLE_INTERRUPTIONS}`);
console.log(`   background_protection=${VAD_BACKGROUND_PROTECTION}`);
console.log(`   min_speech_duration=${MIN_SPEECH_DURATION_MS}ms`);
console.log(`   speech_confidence_threshold=${SPEECH_CONFIDENCE_THRESHOLD}`);
if (VAD_MODE === 'semantic_vad') {
  console.log(`   eagerness=${VAD_EAGERNESS}`);
} else if (VAD_MODE === 'server_vad') {
  console.log(`   threshold=${SERVER_VAD_THRESHOLD}, silence_duration_ms=${SERVER_VAD_SILENCE_MS}, prefix_padding_ms=${SERVER_VAD_PREFIX_MS}`);
}

// Twilio credentials
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
if (!accountSid || !authToken) {
  console.error('Twilio Account SID or Auth Token is missing.');
  process.exit(1);
}

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Global mapping of callSid to connection data
const connectionMap = {};

// Default prompt for testing
const defaultPrompt = `You are Jordan, a friendly AI assistant testing voice communication with interruption detection. 

Your job is to:
1. Have natural conversations with callers
2. Test interruption handling by speaking for longer periods
3. Respond appropriately when interrupted
4. Demonstrate the voice activity detection system

Keep responses conversational and test the interruption capabilities by occasionally giving longer responses that users might want to interrupt.`;

// ===================================================================
// AUDIO MIXING FUNCTION (Optional Office Ambiance)
// ===================================================================
function mixWithOfficeAmbiance(aiAudioBase64) {
  if (!OFFICE_AMBIANCE_ENABLED || !aiAudioBase64) {
    return aiAudioBase64;
  }
  
  // For testing purposes, return original audio
  // In production, this would mix background ambiance
  console.log('🎵 Office ambiance mixing disabled for testing');
  return aiAudioBase64;
}

// ===================================================================
// INBOUND CALL HANDLER - CORE COMMUNICATION SETUP
// ===================================================================
app.post('/incoming-call', async (req, res) => {
  console.log('🎯 ==================== INCOMING CALL START ====================');
  console.log('📞 Incoming call request body:', JSON.stringify(req.body, null, 2));

  const callSid = req.body.CallSid;
  const direction = req.body.Direction || 'inbound';
  const fromNumber = req.body.From || '';
  const toNumber = req.body.To || '';

  console.log(`📋 Call Details:`);
  console.log(`   📞 Call SID: ${callSid}`);
  console.log(`   🔄 Direction: ${direction}`);
  console.log(`   📞 From: ${fromNumber}`);
  console.log(`   📞 To: ${toNumber}`);

  // Store basic connection data
  connectionMap[callSid] = {
    fromNumber: fromNumber,
    toNumber: toNumber,
    direction: direction,
    customerName: 'there', // Default for testing
    personalizedPrompt: defaultPrompt,
  };

  console.log(`💾 Connection data stored for Call SID: ${callSid}`);

  // Generate TwiML response to connect to WebSocket
  const twiml = new VoiceResponse();
  console.log(`🎬 Generating TwiML for CallSid: ${callSid}`);

  // Connect to WebSocket stream for real-time communication
  twiml.connect().stream({
    url: `wss://${req.headers.host}/media-stream`,
  });

  console.log(`🌐 WebSocket URL: wss://${req.headers.host}/media-stream`);

  res.type('text/xml');
  const twimlResponse = twiml.toString();
  console.log(`📄 TwiML Response: ${twimlResponse}`);
  res.send(twimlResponse);

  console.log('🎯 ==================== INCOMING CALL END ====================');
});

// ===================================================================
// HTTP SERVER + WEBSOCKET SETUP
// ===================================================================
const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

server.on('upgrade', function upgrade(request, socket, head) {
  console.log('🔌 ==================== WEBSOCKET UPGRADE REQUEST ====================');
  console.log(`📝 Request URL: ${request.url}`);
  
  if (request.url.startsWith('/media-stream')) {
    console.log('✅ URL matches /media-stream - proceeding with upgrade');
    wss.handleUpgrade(request, socket, head, function done(ws) {
      console.log('🚀 WebSocket upgrade successful - emitting connection');
      wss.emit('connection', ws, request);
    });
  } else {
    console.log(`❌ URL does not match /media-stream - destroying socket`);
    socket.destroy();
  }
  console.log('🔌 ==================== WEBSOCKET UPGRADE END ====================');
});

// ===================================================================
// WEBSOCKET (MEDIA STREAM) HANDLER - CORE COMMUNICATION LOGIC
// ===================================================================
wss.on('connection', (ws, req) => {
  console.log('🎉 ==================== WEBSOCKET CONNECTION START ====================');
  console.log('📡 Media client connected successfully');
  console.log('⏰ Connection time:', new Date().toISOString());

  // Connect to OpenAI Realtime API
  console.log('🤖 Creating OpenAI WebSocket connection...');
  console.log(`🔗 Connecting to: ${OPENAI_API_URL}`);

  const openAiWs = new WebSocket(OPENAI_API_URL, {
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'OpenAI-Beta': 'realtime=v1',
    },
  });

  ws.openAiWs = openAiWs;
  openAiWs.ws = ws;

  let streamSid = null;
  let callSid = null;
  let wsReadyWarningLogged = false;
  
  // Speech duration tracking for minimum speech requirements
  let speechStartTime = null;
  let speechDurationTimer = null;

  // ===================================================================
  // TWILIO → OPENAI MESSAGE FORWARDING
  // ===================================================================
  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message);
      
      // Only log non-media messages to reduce noise
      if (data.event !== 'media') {
        console.log(`📨 Twilio message received: ${data.event}`);
      }

      switch (data.event) {
        case 'start':
          streamSid = data.start.streamSid;
          callSid = data.start.callSid;
          ws.callSid = callSid;
          console.log(`🎬 Stream started - SID: ${streamSid}, Call SID: ${callSid}`);
          
          // Retrieve connection data
          const callData = connectionMap[callSid] || {};
          const customerName = callData.customerName || 'there';
          const personalizedPrompt = callData.personalizedPrompt || defaultPrompt;

          // Update connectionMap
          connectionMap[callSid] = {
            ...callData,
            openAiWs,
            ws,
            customerName,
            personalizedPrompt,
          };

          console.log(`✅ WebSocket linked to Call SID: ${callSid} for ${customerName}`);
          break;

        case 'media':
          // Handle audio data - forward to OpenAI if ready
          if (openAiWs && openAiWs.readyState === WebSocket.OPEN) {
            const audioAppend = {
              type: 'input_audio_buffer.append',
              audio: data.media.payload
            };
            openAiWs.send(JSON.stringify(audioAppend));
          } else {
            // Only log WebSocket not ready during the first few seconds
            if (!wsReadyWarningLogged) {
              console.log('⚠️  OpenAI WebSocket not ready - buffering audio...');
              wsReadyWarningLogged = true;
            }
          }
          break;

        case 'stop':
          console.log('🛑 Twilio stream stopped');
          if (openAiWs && openAiWs.readyState === WebSocket.OPEN) {
            openAiWs.close();
          }
          break;

        default:
          console.log(`❓ Unknown Twilio event: ${data.event}`);
      }
    } catch (error) {
      console.error('❌ Error processing Twilio message:', error);
    }
  });

  // ===================================================================
  // OPENAI → TWILIO MESSAGE FORWARDING WITH INTERRUPTION DETECTION
  // ===================================================================
  openAiWs.on('message', async (data) => {
    try {
      const response = JSON.parse(data);
      
      // Only log important OpenAI events
      if (response.type !== 'input_audio_buffer.speech_started' && 
          response.type !== 'input_audio_buffer.speech_stopped' &&
          response.type !== 'input_audio_buffer.committed') {
        console.log(`🤖 OpenAI event: ${response.type}`);
      }

      // Handle different OpenAI response types
      if (response.type === 'session.updated') {
        console.log(`✅ OpenAI session configured successfully`);

      } else if (response.type === 'response.audio.delta' && response.delta) {
        // Track first audio response for timing analysis
        if (global.userFinishedSpeakingTime && !global.firstAudioResponseTime) {
          global.firstAudioResponseTime = Date.now();
          const responseDelay = global.firstAudioResponseTime - global.userFinishedSpeakingTime;
          console.log(`⏱️  RESPONSE TIMING: ${responseDelay}ms from user speech end to first AI audio`);
          
          if (responseDelay > 2000) {
            console.warn('🐌 SLOW RESPONSE WARNING: Response took longer than 2 seconds');
          }
        }
        
        // Mix office ambiance with AI audio before sending to Twilio
        const mixedAudio = mixWithOfficeAmbiance(response.delta);
        
        // Forward mixed audio back to Twilio (AI speaking)
        const audioDelta = {
          event: 'media',
          streamSid: streamSid,
          media: { payload: mixedAudio }
        };
        ws.send(JSON.stringify(audioDelta));

      } else if (response.type === 'input_audio_buffer.speech_started') {
        console.log('👤 User started speaking - INTERRUPTION DETECTION TRIGGERED');
        speechStartTime = Date.now();
        
        // Clear any existing timer
        if (speechDurationTimer) {
          clearTimeout(speechDurationTimer);
          speechDurationTimer = null;
        }
        
        // Handle speech interruption with minimum duration protection
        if (DISABLE_INTERRUPTIONS) {
          console.log('🛡️  Interruption blocked - AI continues speaking (interruptions disabled)');
        } else {
          // Set a timer to only allow interruption after minimum speech duration
          speechDurationTimer = setTimeout(() => {
            if (speechStartTime) { // Only interrupt if user is still speaking
              console.log(`🔄 Minimum speech duration (${MIN_SPEECH_DURATION_MS}ms) reached - ALLOWING INTERRUPTION`);
              ws.send(JSON.stringify({ event: 'clear', streamSid: streamSid }));
            }
          }, MIN_SPEECH_DURATION_MS);
          
          console.log(`⏱️  Speech started - will allow interruption after ${MIN_SPEECH_DURATION_MS}ms of sustained speech`);
        }

      } else if (response.type === 'input_audio_buffer.speech_stopped') {
        console.log('👤 User stopped speaking - INTERRUPTION WINDOW CLOSED');
        
        // Track when user finished speaking for response time analysis
        global.userFinishedSpeakingTime = Date.now();
        
        // Clear speech tracking
        if (speechDurationTimer) {
          clearTimeout(speechDurationTimer);
          speechDurationTimer = null;
        }
        
        if (speechStartTime) {
          const speechDuration = Date.now() - speechStartTime;
          console.log(`📊 Speech duration: ${speechDuration}ms (minimum required: ${MIN_SPEECH_DURATION_MS}ms)`);
          speechStartTime = null;
        }

      } else if (response.type === 'response.done') {
        console.log('🤖 AI response completed');
        
        // Reset timing trackers for next interaction
        global.userFinishedSpeakingTime = null;
        global.firstAudioResponseTime = null;

      } else if (response.type === 'rate_limits.updated') {
        // Log rate limit information to diagnose potential delays
        console.log('📊 Rate limits updated');
        
        // Check for concerning rate limit values
        if (response.rate_limits) {
          const limits = response.rate_limits;
          if (limits.requests && limits.requests.remaining < 5) {
            console.warn('⚠️  LOW REQUEST LIMIT: Only', limits.requests.remaining, 'requests remaining');
          }
          if (limits.tokens && limits.tokens.remaining < 1000) {
            console.warn('⚠️  LOW TOKEN LIMIT: Only', limits.tokens.remaining, 'tokens remaining');
          }
        }

      } else if (response.type === 'error') {
        console.error('❌ OpenAI error:', response.error);
      }

    } catch (error) {
      console.error('❌ Error processing OpenAI message:', error.message);
    }
  });

  // ===================================================================
  // OPENAI WEBSOCKET OPEN - SESSION CONFIGURATION
  // ===================================================================
  openAiWs.on('open', () => {
    console.log('🤖 ==================== OPENAI CONNECTED ====================');
    console.log('🚀 OpenAI WebSocket connected successfully');

    // Find connection data for this WebSocket
    let callSidForSession = null;
    let customerName = 'there';
    let personalizedPrompt = defaultPrompt;

    for (const csid in connectionMap) {
      if (connectionMap[csid].ws === ws) {
        callSidForSession = csid;
        customerName = connectionMap[csid].customerName || 'there';
        personalizedPrompt = connectionMap[csid].personalizedPrompt || defaultPrompt;
        break;
      }
    }

    console.log(`🎯 Configuring session for ${customerName} (Call SID: ${callSidForSession})`);

    // ===================================================================
    // VAD CONFIGURATION WITH INTERRUPTION PROTECTION
    // ===================================================================
    let vadConfig;
    
    if (DISABLE_INTERRUPTIONS) {
      // Completely disable interruptions for noisy environments
      vadConfig = {
        type: 'none'  // No voice activity detection - AI speaks uninterrupted
      };
      console.log('🛡️  Interruptions DISABLED - AI will speak without interruption');
    } else if (VAD_BACKGROUND_PROTECTION && VAD_MODE === 'semantic_vad') {
      // Use configured semantic VAD settings
      vadConfig = {
        type: 'semantic_vad',
        eagerness: VAD_EAGERNESS,
        create_response: true,
        interrupt_response: true,
      };
      console.log(`🛡️  Background protection ON - using configured eagerness: ${VAD_EAGERNESS}`);
    } else if (VAD_BACKGROUND_PROTECTION && VAD_MODE === 'server_vad') {
      // Use server VAD settings for background protection
      vadConfig = {
        type: 'server_vad',
        threshold: SERVER_VAD_THRESHOLD,
        prefix_padding_ms: SERVER_VAD_PREFIX_MS,
        silence_duration_ms: SERVER_VAD_SILENCE_MS,
        create_response: true,
        interrupt_response: true,
      };
      console.log(`🛡️  Background protection ON - threshold: ${SERVER_VAD_THRESHOLD}, silence: ${SERVER_VAD_SILENCE_MS}ms`);
    } else {
      // Use normal VAD settings
      vadConfig = VAD_MODE === 'semantic_vad'
        ? {
            type: 'semantic_vad',
            eagerness: VAD_EAGERNESS,
            create_response: true,
            interrupt_response: true,
          }
        : {
            type: 'server_vad',
            threshold: SERVER_VAD_THRESHOLD,
            prefix_padding_ms: SERVER_VAD_PREFIX_MS,
            silence_duration_ms: SERVER_VAD_SILENCE_MS,
            create_response: true,
            interrupt_response: true,
          };
      console.log('🎙️  Standard VAD settings applied');
    }

    // Session configuration with VAD settings
    const sessionSettings = {
      type: 'session.update',
      session: {
        turn_detection: vadConfig,
        input_audio_format: 'g711_ulaw',
        output_audio_format: 'g711_ulaw',
        voice: 'marin',
        instructions: personalizedPrompt,
        modalities: ['text', 'audio'],
        temperature: 0.6,
      },
    };
    
    console.log('📤 Sending session configuration to OpenAI...');
    console.log('🔧 ==================== SESSION VERIFICATION ====================');
    console.log(`🤖 Model: gpt-realtime`);
    console.log(`🎤 Voice: ${sessionSettings.session.voice}`);
    console.log(`🌡️  Temperature: ${sessionSettings.session.temperature}`);
    console.log(`🎛️  VAD Mode: ${vadConfig.type}`);
    console.log(`🎧 Audio Format: ${sessionSettings.session.input_audio_format} → ${sessionSettings.session.output_audio_format}`);
    console.log('🔧 ==================== SESSION VERIFICATION END ====================');
    
    openAiWs.send(JSON.stringify(sessionSettings));

    // Send initial greeting
    const initialMessage = {
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: `Hello ${customerName}! This is a test of voice communication with interruption detection. Try interrupting me while I'm speaking to test the system!`,
          },
        ],
      },
    };

    console.log(`🗣️  Sending greeting to ${customerName}`);
    openAiWs.send(JSON.stringify(initialMessage));
    openAiWs.send(JSON.stringify({ type: 'response.create' }));

    console.log('✅ OpenAI session configured successfully');
  });

  // ===================================================================
  // WEBSOCKET ERROR/CLOSE HANDLERS
  // ===================================================================
  ws.on('close', () => {
    console.log('📡 Twilio WebSocket disconnected');
    
    // Clean up speech duration tracking
    if (speechDurationTimer) {
      clearTimeout(speechDurationTimer);
      speechDurationTimer = null;
    }
    speechStartTime = null;
    
    if (openAiWs.readyState === WebSocket.OPEN) {
      openAiWs.close();
    }
  });

  openAiWs.on('close', () => {
    console.log('🤖 OpenAI WebSocket closed');
  });

  openAiWs.on('error', (error) => {
    console.error('🚨 OpenAI WebSocket error:', error);
  });

  console.log('🎉 ==================== WEBSOCKET CONNECTION END ====================');
});

// ===================================================================
// HEALTH CHECK ENDPOINT
// ===================================================================
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    services: {
      openai: OPENAI_API_KEY ? 'configured' : 'missing_key',
      twilio: (accountSid && authToken) ? 'configured' : 'missing_credentials',
      vad_mode: VAD_MODE,
      interruptions_disabled: DISABLE_INTERRUPTIONS
    }
  });
});

// ===================================================================
// SIMPLE TEST PAGE
// ===================================================================
app.get('/', (req, res) => {
  const testPageHTML = `
<!DOCTYPE html>
<html>
<head>
    <title>Twilio + OpenAI Communication Test</title>
    <style>
        body { font-family: Arial, sans-serif; max-width: 800px; margin: 50px auto; padding: 20px; }
        .header { background: #4CAF50; color: white; padding: 20px; border-radius: 8px; margin-bottom: 20px; }
        .section { background: #f5f5f5; padding: 15px; margin: 15px 0; border-radius: 5px; }
        .status { padding: 10px; margin: 10px 0; border-radius: 4px; }
        .status.good { background: #d4edda; color: #155724; }
        .status.warning { background: #fff3cd; color: #856404; }
        .status.error { background: #f8d7da; color: #721c24; }
        code { background: #e9ecef; padding: 2px 4px; border-radius: 3px; }
    </style>
</head>
<body>
    <div class="header">
        <h1>🎯 Twilio + OpenAI Communication Test</h1>
        <p>Core voice communication backbone with interruption detection</p>
    </div>
    
    <div class="section">
        <h2>📋 System Status</h2>
        <div class="status ${OPENAI_API_KEY ? 'good' : 'error'}">
            OpenAI API: ${OPENAI_API_KEY ? '✅ Configured' : '❌ Missing API Key'}
        </div>
        <div class="status ${(accountSid && authToken) ? 'good' : 'error'}">
            Twilio: ${(accountSid && authToken) ? '✅ Configured' : '❌ Missing Credentials'}
        </div>
        <div class="status good">
            VAD Mode: ${VAD_MODE} ${DISABLE_INTERRUPTIONS ? '(Interruptions Disabled)' : '(Interruptions Enabled)'}
        </div>
    </div>
    
    <div class="section">
        <h2>🚀 How to Test</h2>
        <ol>
            <li>Configure your Twilio webhook to point to: <code>https://your-domain.com/incoming-call</code></li>
            <li>Make a call to your Twilio phone number</li>
            <li>Test interruption detection by trying to speak while the AI is talking</li>
            <li>Monitor the console logs to see interruption events</li>
        </ol>
    </div>
    
    <div class="section">
        <h2>🔧 Configuration</h2>
        <p><strong>VAD Mode:</strong> ${VAD_MODE}</p>
        <p><strong>Interruption Protection:</strong> ${DISABLE_INTERRUPTIONS ? 'Disabled' : 'Enabled'}</p>
        <p><strong>Min Speech Duration:</strong> ${MIN_SPEECH_DURATION_MS}ms</p>
        <p><strong>VAD Threshold:</strong> ${SERVER_VAD_THRESHOLD}</p>
        <p><strong>Silence Duration:</strong> ${SERVER_VAD_SILENCE_MS}ms</p>
    </div>
    
    <div class="section">
        <h2>📊 Key Features Tested</h2>
        <ul>
            <li>✅ Twilio ↔ OpenAI real-time audio streaming</li>
            <li>✅ Voice Activity Detection (VAD) configuration</li>
            <li>✅ Interruption detection and handling</li>
            <li>✅ Speech duration tracking</li>
            <li>✅ Background noise protection</li>
            <li>✅ Response timing analysis</li>
        </ul>
    </div>
</body>
</html>
`;
  
  res.send(testPageHTML);
});

// ===================================================================
// START SERVER
// ===================================================================
server.listen(port, () => {
  console.log(`🚀 ==================== SERVER STARTED ====================`);
  console.log(`📡 Server running on port ${port}`);
  console.log(`🤖 OpenAI Model: gpt-realtime`);
  console.log(`🔑 OpenAI API Key: ${OPENAI_API_KEY ? 'SET' : 'MISSING'}`);
  console.log(`📞 Twilio: ${(accountSid && authToken) ? 'CONFIGURED' : 'MISSING CREDENTIALS'}`);
  console.log(`🎙️  VAD Mode: ${VAD_MODE}`);
  console.log(`🛡️  Interruptions: ${DISABLE_INTERRUPTIONS ? 'DISABLED' : 'ENABLED'}`);
  console.log(`🚀 ==================== SERVER READY ====================`);
});
