async function run() {
    try {
        const prompt = "Character concept art, highly detailed: A cinematic, highly detailed environment or character fitting the scene.";
        const seed = Math.floor(Math.random() * 1000000);
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&seed=${seed}&nologo=true`;
        console.log("Fetching:", url);
        const imgRes = await fetch(url);
        console.log("Status:", imgRes.status);
        if (imgRes.ok) {
            console.log("Success");
            const buf = await imgRes.arrayBuffer();
            console.log("Bytes:", buf.byteLength);
        } else {
            console.log("Failed:", await imgRes.text());
        }
    } catch(err) {
        console.error(err);
    }
}
run();
