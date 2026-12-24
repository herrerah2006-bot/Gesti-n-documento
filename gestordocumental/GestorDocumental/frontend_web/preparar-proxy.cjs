const fs = require('node:fs');
fs.mkdirSync('proxy-dist', { recursive: true });
fs.writeFileSync('proxy-dist/robots.txt', 'User-agent: *\nDisallow: /\n');
