import os
import urllib.request
import json

api_key = os.environ.get("GEMINI_API_KEY", "")
url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key={api_key}"

prompt = """
You are an expert AI video director.
Analyze this script and return a valid JSON object.
1. Extract the primary character's physical description and style. You must extract a character if any person, animal, or entity is mentioned. If there is absolutely no specific primary character, set characterDescription to "NONE".
2. Break the script down into a sequence of scenes.

Format exactly like this JSON:
{
    "characterDescription": "String (description or 'NONE')",
    "scenes": [
        { "prompt": "String", "script": "String" }
    ]
}

Script: A brave knight named Arthur fights a dragon.
"""

payload = {
    "contents": [{"parts": [{"text": prompt}]}],
    "generationConfig": {"responseMimeType": "application/json"}
}

req = urllib.request.Request(url, data=json.dumps(payload).encode('utf-8'), headers={'Content-Type': 'application/json'})

try:
    response = urllib.request.urlopen(req)
    print(response.read().decode('utf-8'))
except urllib.error.HTTPError as e:
    print(f"HTTP Error: {e.code}")
    print(e.read().decode('utf-8'))
