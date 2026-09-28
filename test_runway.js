const RunwayML = require('@runwayml/sdk');
const RUNWAYML_API_KEY = process.env.RUNWAYML_API_KEY || "";
const client = new RunwayML({ apiKey: RUNWAYML_API_KEY });

async function test() {
    try {
        const dummyBase64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        const task = await client.imageToVideo.create({
            model: 'gen3a_turbo',
            promptImage: dummyBase64,
            promptText: "Test prompt",
        });
        console.log("Runway API is working. Task:", task);
    } catch (e) {
        console.log("Runway API Error:", e.message);
    }
}
test();
