# Ruko

Ruko ("stop") listens to a phone call on speaker, spots a scam as it happens, and interrupts out loud in your parent's own language.

[![Watch the demo: a Hindi scam call stopped by a Telugu warning](submissions/ruko-thumbnail.png)](https://youtu.be/Yg3zksVD1JM)

**[Try Ruko live](https://ruko-nu-livid.vercel.app)**: choose a warning language, then press **Play a sample scam call**.

[Watch the 17-second demo](https://youtu.be/Yg3zksVD1JM). Built for the Sarvam Year-End Hackathon, Save More Money track.

## How it works

1. **Saaras v4** turns the call into text, whatever Indian language or mix the caller uses.
2. **Sarvam 105B** judges the call as safe, suspicious or a scam. It must quote the caller's own threat or demand before Ruko raises the alarm.
3. **Sarvam Prism** checks the same words separately and gives the probability that the caller has made a threat or demand. It can raise the level when it is at least 90% sure, but never lower it.
4. **Bulbul v4 Flash** speaks the warning in the language you chose: Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Gujarati, Bengali, Punjabi, Odia or English.

When the alarm sounds, Ruko also offers **Alert family on WhatsApp**, with a message that quotes the caller, **Call family** and **Call 1930**. Save the family number under **Family member to alert**. It stays in your browser until you press send or call. You press send yourself: Ruko never messages anyone on its own.

## Set up

You need Windows, Chrome or Edge, and a [Sarvam API key](https://indus.sarvam.ai/key-management).

1. Create a file named `.env` in this folder containing `SARVAM_API_KEY=your_key`.
2. Start the server:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File server.ps1
   ```

3. Open http://localhost:5178 and choose the warning language.
4. Press **Play a sample scam call**, or put a real call on speaker and press **Start listening**.

The sample calls are fictional and voiced by Bulbul. They are transcribed and judged live, like microphone audio.

## Host it

The routes in `api/` run on Vercel's free plan.

1. Import this repository at [vercel.com/new](https://vercel.com/new) and keep the default settings.
2. Add an environment variable named `SARVAM_API_KEY` with your key.
3. Deploy.

The hosted routes accept only Ruko's own requests, with size and rate limits. The key never reaches the browser.

## Test results

44 fictional calls, four in each of 11 languages, were run through the live path on 28 December 2026: Bulbul voiced each sentence at telephone quality (8 kHz), Saaras transcribed it, and Ruko judged the call after every sentence.

| | Result |
|---|---|
| Scam calls that raised the alarm | 22 of 22 |
| Alarm raised before the caller's last sentence | 10 of 22 |
| Normal calls with no alarm | 22 of 22 |
| Normal calls that showed "Be careful" at some point | 2 of 22 |

The scams include digital arrest, fake KYC, OTP, card details, UPI refund, screen sharing, a relative in trouble and investment fraud. The normal calls include hard ones: a bank reminder, a police visit for a passport, a delivery code and a child mentioning a hostel fee. The police visit and one bank call showed "Be careful".

This is a small set of scripted calls with clear, computer-made voices. Each has one result: 16 of them first stopped at a rate limit, before a full result, and were run again. The wording has not been checked by native speakers. Expect lower results on real calls, with noise, accents and people talking over each other.

The calls are in [tests/calls.js](tests/calls.js) and every transcript and verdict is in [tests/results](tests/results). To run a language again, delete its file in `tests/results`, start the server and open http://localhost:5178/tests/index.html?run=hi-IN. This uses your Sarvam credits.

## Limits

- Ruko can be wrong. If unsure, hang up and call your family or 1930, the cybercrime helpline.
- Call audio is sent to Sarvam AI for processing. Ruko does not save it.
- This is an early version. Listening through the microphone has been tested with only four sample calls played through laptop speakers, not yet with real phone calls or in noisy rooms.
