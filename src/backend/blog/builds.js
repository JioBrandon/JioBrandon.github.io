'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const run = promisify(execFile);

function createQueue(blog, { publish = false, execute = run } = {}) {
  const repo = path.resolve(blog, '../../..');
  const history = new Map();
  let sequence = 0;
  let chain = Promise.resolve();
  function git(...args) {
    return execute('git', args, { cwd: repo, timeout: 60000 });
  }
  async function build(job) {
    job.status = 'building';
    const { stdout, stderr } = await execute(
      process.execPath,
      [path.join(blog, 'node_modules', 'hexo', 'bin', 'hexo'), 'generate', '--force', '--bail'],
      { cwd: blog, timeout: 120000, maxBuffer: 4194304 }
    );
    if (/^(FATAL|ERROR)\b/m.test(stdout + '\n' + stderr)) throw Error('生成失败');
    job.built = true;
    job.status = 'built';
  }
  async function publishChanges(job) {
    job.status = 'publishing';
    const branch = (await git('branch', '--show-current')).stdout.trim();
    if (branch !== 'master') throw Error('仅允许在生产 master 分支推送');
    if (!job.commit) {
      // Only stage and commit the exact sources referenced by this save.
      await git('add', '--', ...job.files);
      if (!(await git('diff', '--cached', '--name-only', '--', ...job.files)).stdout.trim()) {
        job.status = 'unchanged';
        return;
      }
      await git(
        'commit',
        '--only',
        '-m',
        'auto: 管理面板更新 ' + new Date().toISOString(),
        '--',
        ...job.files
      );
      job.commit = (await git('rev-parse', 'HEAD')).stdout.trim();
    }
    await git('push', 'origin', job.commit + ':refs/heads/master');
    job.status = 'pushed';
  }
  function schedule(job) {
    job.status = 'queued';
    job.error = null;
    chain = chain.then(async () => {
      try {
        if (!job.built) await build(job);
        if (publish) await publishChanges(job);
      } catch {
        job.error = job.built
          ? '推送失败，请检查生产分支与远端连接'
          : '构建失败，请检查内容格式和服务端日志';
        job.status = job.built ? 'push_failed' : 'build_failed';
        console.error('[admin]', job.id, job.error);
      }
    });
    return job.id;
  }
  return {
    enqueue(files) {
      const job = {
        id: ++sequence,
        files: [...new Set(files)].map((f) => path.relative(repo, f)),
        publish,
        built: false,
        created: Date.now(),
      };
      history.set(job.id, job);
      for (const [id, old] of history) {
        if (history.size <= 60) break;
        if (['built', 'unchanged', 'pushed'].includes(old.status)) history.delete(id);
      }
      return schedule(job);
    },
    find(id) {
      const job = history.get(id === undefined ? sequence : Number(id));
      if (!job) return null;
      const { files, ...summary } = job;
      return summary;
    },
    retry(id) {
      const job = history.get(Number(id));
      if (!job || !['build_failed', 'push_failed'].includes(job.status)) return null;
      return schedule(job);
    },
    done: () => chain,
  };
}
module.exports = { createQueue };
