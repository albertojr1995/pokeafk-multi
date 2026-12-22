// Memória de um processo no Windows, a mesma do Gerenciador de Tarefas: o "conjunto de trabalho privado".
// O Electron só entrega o conjunto de trabalho inteiro, que conta a memória compartilhada uma vez em cada
// processo; somando os processos do app, o total saía quase o dobro do real.
// Devolve uma função pid -> bytes (ou null), ou null se não der para usar neste computador.
module.exports = () => {
  if (process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const kernel = koffi.load('kernel32.dll');
    const CONTADORES = koffi.struct('PROCESS_MEMORY_COUNTERS_EX2', {
      cb: 'uint32', PageFaultCount: 'uint32',
      PeakWorkingSetSize: 'size_t', WorkingSetSize: 'size_t',
      QuotaPeakPagedPoolUsage: 'size_t', QuotaPagedPoolUsage: 'size_t',
      QuotaPeakNonPagedPoolUsage: 'size_t', QuotaNonPagedPoolUsage: 'size_t',
      PagefileUsage: 'size_t', PeakPagefileUsage: 'size_t', PrivateUsage: 'size_t',
      PrivateWorkingSetSize: 'size_t', SharedCommitUsage: 'uint64',
    });
    const abrir = kernel.func('void * __stdcall OpenProcess(uint32 acesso, int herdar, uint32 pid)');
    const fechar = kernel.func('int __stdcall CloseHandle(void *h)');
    const medir = kernel.func('int __stdcall K32GetProcessMemoryInfo(void *h, _Inout_ PROCESS_MEMORY_COUNTERS_EX2 *c, uint32 cb)');
    const cb = koffi.sizeof(CONTADORES);
    return (pid) => {
      const h = abrir(0x1000, 0, pid);                  // PROCESS_QUERY_LIMITED_INFORMATION
      if (!h) return null;
      try {
        const c = { cb };
        return medir(h, c, cb) ? Number(c.PrivateWorkingSetSize) || null : null;
      } finally { fechar(h); }
    };
  } catch { return null; }
};
