const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegStatic);

const file = 'c:/Users/Admin/.gemini/antigravity/scratch/video_agent/public/images/favicon.png'; // Assuming there's a dummy image, or I can create one. Wait, let's create a test image first or just use a color source.

ffmpeg('color=c=red:s=1920x1080:d=2')
    .inputFormat('lavfi')
    .videoFilters([
        "zoompan=z='1.2':d=60:x='if(eq(on,1),iw,x-2)':y='ih/2-(ih/zoom/2)':s=1920x1080",
        "eq=contrast=1.15:saturation=1.1",
        "vignette=PI/4"
    ])
    .outputOptions(['-pix_fmt', 'yuv420p'])
    .save('test_movie_effect.mp4')
    .on('end', () => console.log('success'))
    .on('error', (e) => console.log('error', e.message));
