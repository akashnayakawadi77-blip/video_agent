async function test() {
    const res = await fetch('http://localhost:8085/api/analyze-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ script: "A brave knight named Arthur fights a dragon." })
    });
    const data = await res.json();
    console.log(JSON.stringify(data, null, 2));
}
test();
