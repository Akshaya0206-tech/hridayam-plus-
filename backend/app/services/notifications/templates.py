"""Approved patient-reminder templates. Previews only: nothing is ever sent.

Translations are demonstration text and need review by a native-speaking clinician
before real use.
"""

TEMPLATES = {
    "echo_reminder": {
        "en": "Hello {name}. Your heart scan (Echo) is on {date} at {time}, {place}. Please bring this message and your old reports. Contact your ASHA worker if you need help with travel.",
        "ta": "வணக்கம் {name}. உங்கள் இதய ஸ்கேன் (எக்கோ) {date} அன்று {time} மணிக்கு {place}-இல் உள்ளது. இந்தச் செய்தியையும் பழைய அறிக்கைகளையும் கொண்டு வாருங்கள். பயண உதவி தேவைப்பட்டால் உங்கள் ஆஷா பணியாளரைத் தொடர்பு கொள்ளுங்கள்.",
        "hi": "नमस्ते {name}. आपकी हृदय जाँच (इको) {date} को {time} बजे {place} में है। कृपया यह संदेश और पुरानी रिपोर्ट साथ लाएँ। यात्रा में मदद चाहिए तो अपनी आशा कार्यकर्ता से संपर्क करें।",
        "te": "నమస్కారం {name}. మీ గుండె స్కాన్ (ఎకో) {date} న {time} గంటలకు {place} లో ఉంది. ఈ సందేశాన్ని, పాత నివేదికలను తీసుకురండి. ప్రయాణంలో సహాయం కావాలంటే మీ ఆశా కార్యకర్తను సంప్రదించండి.",
    },
    "echo_missed": {
        "en": "Hello {name}. You missed your heart scan (Echo) at {place}. Please contact your ASHA worker to choose a new date.",
        "ta": "வணக்கம் {name}. {place}-இல் உங்கள் இதய ஸ்கேன் (எக்கோ) தவறிவிட்டது. புதிய தேதியைத் தேர்வு செய்ய உங்கள் ஆஷா பணியாளரைத் தொடர்பு கொள்ளுங்கள்.",
        "hi": "नमस्ते {name}. {place} में आपकी हृदय जाँच (इको) छूट गई है। नई तारीख चुनने के लिए अपनी आशा कार्यकर्ता से संपर्क करें।",
        "te": "నమస్కారం {name}. {place} లో మీ గుండె స్కాన్ (ఎకో) తప్పిపోయింది. కొత్త తేదీని ఎంచుకోవడానికి మీ ఆశా కార్యకర్తను సంప్రదించండి.",
    },
    "phc_visit": {
        "en": "Hello {name}. Your health centre doctor would like to see you at {place}. Please visit by {date}.",
        "ta": "வணக்கம் {name}. உங்கள் சுகாதார நிலைய மருத்துவர் உங்களை {place}-இல் சந்திக்க விரும்புகிறார். {date}-க்குள் வாருங்கள்.",
        "hi": "नमस्ते {name}. आपके स्वास्थ्य केंद्र के डॉक्टर आपसे {place} में मिलना चाहते हैं। कृपया {date} तक आएँ।",
        "te": "నమస్కారం {name}. మీ ఆరోగ్య కేంద్ర వైద్యుడు మిమ్మల్ని {place} లో కలవాలనుకుంటున్నారు. దయచేసి {date} లోగా రండి.",
    },
}


def render(key: str, **values: str) -> dict[str, str]:
    return {lang: text.format(**values) for lang, text in TEMPLATES[key].items()}
