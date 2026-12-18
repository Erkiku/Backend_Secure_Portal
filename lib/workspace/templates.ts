import type { RuntimeTemplate } from '@/types';

export const RUNTIME_TEMPLATES: Record<
  RuntimeTemplate,
  {
    label: string;
    description: string;
    files: Record<string, string>;
  }
> = {
  'web-html': {
    label: 'HTML / CSS / JS Web',
    description: 'Browser-ready web app with instant Live Preview inside the IDE.',
    files: {
      'README.md':
        '# Team Web Project\n\nEdit `index.html`, `styles.css`, and `app.js` then toggle **Live Preview**.\n',
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Technoriti Team Project</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="container">
    <span class="badge">Technoriti Workspace</span>
    <h1>Build Freely. Use AI Fairly.</h1>
    <p id="status">Workspace ready. Edit index.html or app.js to see live updates.</p>
    <button id="actionBtn">Run Interactive Check</button>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
      'styles.css': `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, sans-serif;
  background: #060b18;
  color: #f1f5f9;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem;
}
.container {
  max-width: 560px;
  padding: 2rem;
  border-radius: 16px;
  border: 1px solid rgba(56, 189, 248, 0.25);
  background: #0b132b;
}
.badge {
  display: inline-block;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.15);
  color: #38bdf8;
  margin-bottom: 1rem;
}
h1 { font-size: 1.75rem; margin-bottom: 0.75rem; }
p { color: #94a3b8; line-height: 1.5; margin-bottom: 1.5rem; }
button {
  background: #38bdf8;
  color: #060b18;
  border: none;
  padding: 0.65rem 1.25rem;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
}
button:hover { background: #7dd3fc; }
`,
      'app.js': `const btn = document.getElementById('actionBtn');
const statusEl = document.getElementById('status');
let clicks = 0;

btn?.addEventListener('click', () => {
  clicks += 1;
  if (statusEl) {
    statusEl.textContent = \`Interactive check passed (\${clicks}x) at \${new Date().toLocaleTimeString()}\`;
  }
});
`,
    },
  },

  'node-express': {
    label: 'Node.js + Express API',
    description: 'Backend REST API workspace with Node.js runtime and test script.',
    files: {
      'README.md':
        '# Node.js Backend Workspace\n\nRun `node index.js` or `node --test` in the integrated terminal.\n',
      'package.json': `{
  "name": "team-node-service",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node index.js",
    "test": "node --test"
  }
}
`,
      'index.js': `import http from 'node:http';

export function createHealthPayload() {
  return { status: 'ok', timestamp: new Date().toISOString() };
}

if (import.meta.url === \`file://\${process.argv[1]}\`) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(createHealthPayload()));
  });
  server.listen(3001, () => console.log('API running on port 3001'));
}
`,
      'index.test.js': `import test from 'node:test';
import assert from 'node:assert/strict';
import { createHealthPayload } from './index.js';

test('health payload returns ok', () => {
  const payload = createHealthPayload();
  assert.equal(payload.status, 'ok');
});
`,
    },
  },

  nextjs: {
    label: 'Next.js / TypeScript',
    description: 'Full-stack React + TypeScript starter layout.',
    files: {
      'README.md': '# Next.js Team Project\n\nTypeScript + React project structure.\n',
      'package.json': `{
  "name": "team-nextjs-app",
  "version": "0.1.0",
  "private": true
}
`,
      'src/app/page.tsx': `export default function HomePage() {
  return (
    <main>
      <h1>Technoriti Next.js Starter</h1>
      <p>Start building your solution here.</p>
    </main>
  );
}
`,
      'src/lib/logic.ts': `export function solveChallenge(input: string): string {
  return input.trim().toUpperCase();
}
`,
    },
  },

  'python-flask': {
    label: 'Python + Flask / Data',
    description: 'Python 3 workspace for backend APIs, algorithms, and debugging.',
    files: {
      'README.md':
        '# Python Workspace\n\nRun `python app.py` or `python -m unittest` in the integrated terminal.\n',
      'requirements.txt': 'flask>=3.0.0\n',
      'app.py': `def health_check():
    return {"status": "ok", "service": "team-python-app"}


if __name__ == "__main__":
    print(health_check())
`,
      'test_app.py': `import unittest
from app import health_check


class AppTest(unittest.TestCase):
    def test_health(self):
        self.assertEqual(health_check()["status"], "ok")


if __name__ == "__main__":
    unittest.main()
`,
    },
  },

  blank: {
    label: 'Blank Workspace',
    description: 'Empty isolated workspace with README.md.',
    files: {
      'README.md': '# Team Workspace\n\nCreate your project files from the explorer.\n',
    },
  },
};
