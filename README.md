# Twilio + OpenAI Communication Test

This is the core communication backbone extracted from your working project that handles voice communication between an AI and a human agent over the phone with interruption detection capabilities.

## 🎯 What This Tests

- **Real-time voice streaming** between Twilio and OpenAI
- **Interruption detection** and handling
- **Voice Activity Detection (VAD)** configuration
- **Speech duration tracking** to prevent false interruptions
- **Background noise protection**
- **Response timing analysis**

## 🚀 Quick Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   ```bash
   cp env.example .env
   ```
   
   Edit `.env` with your credentials:
   ```env
   OPENAI_API_KEY=your_openai_api_key_here
   TWILIO_ACCOUNT_SID=your_twilio_account_sid
   TWILIO_AUTH_TOKEN=your_twilio_auth_token
   ```

3. **Start the server:**
   ```bash
   npm start
   ```

4. **Configure Twilio webhook:**
   - Point your Twilio phone number webhook to: `https://your-domain.com/incoming-call`
   - Make sure it's a POST request

5. **Test the system:**
   - Call your Twilio phone number
   - Try interrupting the AI while it's speaking
   - Monitor console logs for interruption events

## 🔧 Key Configuration Options

### Voice Activity Detection (VAD)
- `VAD_MODE`: `server_vad` or `semantic_vad`
- `SERVER_VAD_THRESHOLD`: Sensitivity (0.1-1.0, default: 0.7)
- `SERVER_VAD_SILENCE_MS`: Silence duration before stopping (default: 150ms)

### Interruption Protection
- `DISABLE_INTERRUPTIONS`: Set to `true` to disable all interruptions
- `MIN_SPEECH_DURATION_MS`: Minimum speech duration before allowing interruption (default: 200ms)
- `VAD_BACKGROUND_PROTECTION`: Enable background noise protection

## 📊 What to Watch in Logs

When testing, look for these key log messages:

```
👤 User started speaking - INTERRUPTION DETECTION TRIGGERED
🔄 Minimum speech duration (200ms) reached - ALLOWING INTERRUPTION  
👤 User stopped speaking - INTERRUPTION WINDOW CLOSED
⏱️  RESPONSE TIMING: 1250ms from user speech end to first AI audio
```

## 🎛️ Core Components

### 1. Twilio Integration (`/incoming-call`)
- Handles incoming calls
- Sets up WebSocket stream for real-time audio

### 2. WebSocket Handler (`/media-stream`)
- Manages Twilio ↔ OpenAI audio streaming
- Implements interruption detection logic
- Tracks speech timing and duration

### 3. OpenAI Configuration
- Configures VAD settings based on environment
- Sets up real-time audio processing
- Handles interruption events

## 🧪 Testing Scenarios

1. **Basic Communication**: Call and have a normal conversation
2. **Interruption Test**: Try to interrupt while AI is speaking
3. **Background Noise**: Test with background noise to see protection
4. **Response Timing**: Check how quickly AI responds after you stop speaking

## 🛡️ Interruption Protection Features

- **Minimum Speech Duration**: Prevents quick background noise from interrupting
- **Background Noise Protection**: Adjusts VAD sensitivity for noisy environments
- **Speech Confidence Threshold**: Only processes confident speech detection
- **Graceful Fallback**: If interruption detection fails, continues normally

## 📈 Performance Monitoring

The system logs key metrics:
- Response timing (user stops speaking → AI starts responding)
- Speech duration tracking
- VAD sensitivity adjustments
- Rate limit monitoring

## 🔍 Troubleshooting

**No interruptions working?**
- Check `DISABLE_INTERRUPTIONS` is `false`
- Verify `MIN_SPEECH_DURATION_MS` isn't too high
- Try adjusting `SERVER_VAD_THRESHOLD`

**Too sensitive to background noise?**
- Enable `VAD_BACKGROUND_PROTECTION=true`
- Increase `SERVER_VAD_THRESHOLD` (less sensitive)
- Increase `MIN_SPEECH_DURATION_MS`

**AI responds too slowly?**
- Check your internet connection
- Monitor rate limits in logs
- Verify OpenAI API key has sufficient quota

## 🎯 Next Steps

This is just the communication backbone. To extend it:

1. Add your business logic in the AI prompt
2. Implement call recording if needed  
3. Add database logging for call analytics
4. Integrate with your CRM or business systems
5. Add more sophisticated interruption handling rules

The core interruption detection and voice streaming will work the same way regardless of what business logic you add on top.
