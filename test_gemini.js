const key = process.env.GEMINI_API_KEY || "";
const test = async () => {
    const models = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.5-flash-latest', 'gemini-2.0-flash', 'gemini-pro', 'gemini-2.5-flash'];
    for (let m of models) {
        try {
            const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + key, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: 'hi' }] }] })
            });
            const data = await res.json();
            console.log(m, data.error ? data.error.message : 'SUCCESS');
        } catch (e) {
            console.log(m, e.message);
        }
    }
};
test();
