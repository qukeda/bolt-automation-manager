import { useState, useEffect, useRef } from 'react'
import { 
  Plus, Play, Trash2, Edit2, Settings, Terminal, Activity, CheckCircle, XCircle, Clock,
  Layers, Search, FileText, ChevronRight, AlertCircle, Calendar
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

interface Script {
  id: string
  name: string
  command: string
  schedule: string
  isActive: boolean
  lastRun?: number
  lastStatus?: 'success' | 'error' | 'running'
}

interface LogEntry {
  id: string
  text: string
  isError?: boolean
  timestamp: number
}

const parseChineseToCron = (input: string): string | null => {
  const text = input.trim()
  if (!text) return null

  // 1. 每隔 X 秒/分钟/小时
  const intervalMatch = text.match(/(每隔|每|隔)(\d+)(秒|分钟|小时|天)/)
  if (intervalMatch) {
    const val = intervalMatch[2]
    const unit = intervalMatch[3]
    if (unit === '秒') return `*/${val} * * * * *`
    if (unit === '分钟') return `*/${val} * * * *`
    if (unit === '小时') return `0 */${val} * * *`
    if (unit === '天') return `0 0 */${val} * *`
  }

  // 2. 每天/每周几 X点X分
  const dayOfWeekMap: Record<string, string> = { '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '日': '0', '天': '0' }
  const weeklyMatch = text.match(/每周([一二三四五六日\d])\s*(下午|晚上|上午|早上)?\s*(\d{1,2})点?(\d{1,2})?分?/)
  const dailyMatch = text.match(/(每天|每日|每天早上|每天下午|每天晚上|下午|上午|早上)\s*(\d{1,2})点?(\d{1,2})?分?/)
  
  const match = weeklyMatch || dailyMatch
  if (match) {
    let hour = parseInt(match[weeklyMatch ? 3 : 2])
    const minute = match[weeklyMatch ? 4 : 3] || '0'
    const period = match[weeklyMatch ? 2 : 1]
    const dayOfWeek = weeklyMatch ? (dayOfWeekMap[match[1]] || match[1]) : '*'

    if ((period === '下午' || period === '晚上' || period === '每天晚上' || period === '每天下午') && hour < 12) hour += 12
    if ((period === '上午' || period === '早上' || period === '每天早上') && hour === 12) hour = 0
    
    return `${minute} ${hour} * * ${dayOfWeek}`
  }

  // 3. 常见简洁词汇
  if (text === '每小时' || text === '每小时整点') return '0 * * * *'
  if (text === '每天' || text === '每日') return '0 10 * * *'
  if (text === '每分钟') return '* * * * *'

  return null
}

const cronToChinese = (cron: string): string => {
  if (!cron) return '未设置'
  const parts = cron.trim().split(/\s+/)
  if (parts.length === 6) {
    if (parts[0].startsWith('*/')) return `每 ${parts[0].split('/')[1]} 秒`
    return cron
  }
  if (parts.length !== 5) return cron 

  const [m, h, d, mo, dw] = parts
  const timeStr = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`

  if (m === '0' && h === '*' && d === '*' && mo === '*' && dw === '*') return '每小时整点'
  if (m.startsWith('*/') && h === '*' && d === '*' && mo === '*' && dw === '*') return `每 ${m.split('/')[1]} 分钟`
  
  if (d === '*' && mo === '*' && dw === '*') return `每天 ${timeStr}`
  if (d === '*' && mo === '*' && dw !== '*') {
    const days = ['日', '一', '二', '三', '四', '五', '六']
    return `每周${days[parseInt(dw)]} ${timeStr}`
  }

  return cron
}

function App() {
  const [scripts, setScripts] = useState<Script[]>([])
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [currentTab, setCurrentTab] = useState('dashboard')
  const [showModal, setShowModal] = useState(false)
  const [editingScript, setEditingScript] = useState<Partial<Script> | null>(null)
  const [showLogs, setShowLogs] = useState(false)
  const [isAdvanced, setIsAdvanced] = useState(false)
  const [nextRuns, setNextRuns] = useState<Record<string, number | null>>({})
  const [activeTab, setActiveTab] = useState<'tasks' | 'logs' | 'settings'>('tasks')
  const [viewingScriptId, setViewingScriptId] = useState<string | null>(null)
  const [selectedLogs, setSelectedLogs] = useState<string>('')
  const [isLaunchAtLogin, setIsLaunchAtLogin] = useState(false)
  const [logSearchQuery, setLogSearchQuery] = useState('')
  
  const logEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Initial fetch
    window.api.getScripts().then(setScripts)

    // Log listener
    const unsubsLog = window.api.onLog((data: any) => {
      setLogs(prev => [...prev.slice(-100), {
        id: Math.random().toString(),
        text: data.data,
        isError: data.isError,
        timestamp: Date.now()
      }])
      setShowLogs(true)
    })

    // Status listener
    const unsubsStatus = window.api.onStatusChange((data: any) => {
      setScripts(prev => prev.map(s => 
        s.id === data.id ? { ...s, lastStatus: data.status, lastRun: data.lastRun || s.lastRun } : s
      ))
    })

    window.api.getLoginItemSettings().then(settings => {
      setIsLaunchAtLogin(settings.openAtLogin)
    })

    // Next runs listener
    const unsubsNextRun = window.api.onNextRunsUpdate((data: any) => {
      setNextRuns(data)
    })

    return () => {
      unsubsLog()
      unsubsStatus()
      unsubsNextRun()
    }
  }, [])

  useEffect(() => {
    window.api.getNextRuns().then(setNextRuns)
  }, [scripts])

  useEffect(() => {
    // 仅在控制台显示时进行内部滚动，且限制在 logs-body 容器内
    if (showLogs && logEndRef.current) {
      logEndRef.current.scrollIntoView({ block: 'nearest' })
    }
  }, [logs, showLogs])

  const handleToggle = async (id: string) => {
    const updated = await window.api.toggleScript(id)
    setScripts(updated)
  }

  const handleDelete = async (id: string) => {
    if (confirm('确定要删除这个脚本任务吗？')) {
      const updated = await window.api.deleteScript(id)
      setScripts(updated)
    }
  }

  const handleManualRun = (id: string) => {
    window.api.manualRun(id)
  }

  const handleViewLogs = async (id: string) => {
    const logsData = await window.api.getScriptLogs(id)
    setSelectedLogs(logsData)
    setViewingScriptId(id)
  }

  const handleClearLogs = async (id: string) => {
    if (confirm('确定要清空该任务的所有历史日志吗？')) {
      await window.api.clearScriptLogs(id)
      setSelectedLogs('日志已清空')
    }
  }

  const toggleLaunchAtLogin = async () => {
    const newState = !isLaunchAtLogin
    await window.api.setLoginItemSettings({ openAtLogin: newState })
    setIsLaunchAtLogin(newState)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingScript?.name || !editingScript?.command) return

    const newScript = {
      ...editingScript,
      id: editingScript.id || Math.random().toString(36).substr(2, 9),
      isActive: editingScript.isActive ?? true,
      schedule: editingScript.schedule || ''
    } as Script

    const updated = await window.api.saveScript(newScript)
    setScripts(updated)
    setShowModal(false)
    setEditingScript(null)
  }

  return (
    <div className="sidebar-layout">
      <div className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-dot" />
          <span>Bolt</span>
        </div>
        <nav className="sidebar-nav">
          <button 
            className={`nav-item ${activeTab === 'tasks' ? 'active' : ''}`}
            onClick={() => setActiveTab('tasks')}
          >
            <Layers size={21} />
            任务管理
          </button>
          <button 
            className={`nav-item ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setActiveTab('logs');
            }}
          >
            <FileText size={21} />
            相关日志
          </button>
          <button 
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              setActiveTab('settings');
            }}
          >
            <Settings size={21} />
            系统设置
          </button>
        </nav>
      </div>

      <div className="app-content main-content">
        {activeTab === 'tasks' ? (
          <div>
            <header className="header">
              <div className="title-section">
                <h1>Scripts Manager</h1>
                <p>管理您的自动化任务周期和状态</p>
              </div>
              <button className="btn-primary" onClick={() => { setEditingScript({}); setShowModal(true); setIsAdvanced(false); }}>
                <Plus size={20} />
                新建脚本
              </button>
            </header>

            <div className="script-grid">
              {scripts.map(script => (
                <motion.div 
                  layout
                  key={script.id} 
                  className="script-card"
                >
                  <div className="card-header">
                    <div className={`status-badge status-${script.isActive ? (script.lastStatus || 'idle') : 'inactive'}`}>
                      {script.isActive ? (script.lastStatus || 'idle') : 'PAUSED'}
                    </div>
                    <label className="switch">
                      <input 
                        type="checkbox" 
                        checked={script.isActive}
                        onChange={() => handleToggle(script.id)}
                      />
                      <span className="slider"></span>
                    </label>
                  </div>
                  
                  <div className="script-info">
                    <h3>{script.name}</h3>
                    <p>{script.command}</p>
                  </div>

                  <div className="card-footer">
                    <div className="status-board">
                      <div className="schedule-badge">
                        <Clock size={12} />
                        <span>{cronToChinese(script.schedule)}</span>
                      </div>
                      
                      <div className="status-details">
                        {script.lastRun ? (
                          <div className="detail-item">
                            <span className="dot success-dot" />
                            上次: {new Date(script.lastRun).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        ) : (
                          <div className="detail-item">
                            <span className="dot" />
                            从未运行
                          </div>
                        )}
                        
                        <div className={`detail-item next-run ${script.isActive ? 'active' : ''}`}>
                          <span className={`dot ${script.isActive ? 'pulse-dot' : ''}`} />
                          {script.isActive ? (
                            nextRuns[script.id] !== undefined ? (
                              nextRuns[script.id] ? (
                                `下回: ${new Date(nextRuns[script.id]!).toLocaleDateString() === new Date().toLocaleDateString() ? '' : (new Date(nextRuns[script.id]!).getMonth() + 1) + '/' + new Date(nextRuns[script.id]!).getDate() + ' '}${new Date(nextRuns[script.id]!).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })}`
                              ) : '暂无后续计划'
                            ) : '正在计算...'
                          ) : '调度暂停'}
                        </div>
                      </div>
                    </div>

                    <div className="actions">
                      <button className="icon-btn" onClick={() => handleManualRun(script.id)} title="立即运行">
                        <Play size={16} fill="currentColor" />
                      </button>
                      <button className="icon-btn" onClick={() => { setEditingScript(script); setShowModal(true); setIsAdvanced(script.schedule?.split(' ').length !== 5 && !!script.schedule); }} title="编辑">
                        <Edit2 size={16} />
                      </button>
                      <button className="icon-btn" onClick={() => handleDelete(script.id)} title="删除">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        ) : activeTab === 'logs' ? (
          <div className="container" style={{ padding: '32px', height: '100%', display: 'flex', flexDirection: 'column' }}>
            <header className="header" style={{ padding: '0 0 24px 0', marginBottom: '0' }}>
              <div>
                <h1 style={{ fontSize: '24px' }}>Log Center</h1>
                <p style={{ fontSize: '13px' }}>查看历史脚本执行记录与运行日志</p>
              </div>
            </header>
            
            <div className="logs-gallery-layout" style={{ flex: 1, minHeight: 0 }}>
              <div className="logs-nav" style={{ width: '220px' }}>
                <div className="search-box">
                  <Search size={16} />
                  <input 
                    placeholder="搜索任务..." 
                    value={logSearchQuery}
                    onChange={(e) => setLogSearchQuery(e.target.value)}
                  />
                </div>
                <div className="log-script-list">
                  {scripts.filter(s => 
                    s.name.toLowerCase().includes(logSearchQuery.toLowerCase()) || 
                    s.command.toLowerCase().includes(logSearchQuery.toLowerCase())
                  ).map(s => (
                    <div 
                      key={s.id} 
                      className={`log-script-item ${viewingScriptId === s.id ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewLogs(s.id);
                      }}
                    >
                      <FileText size={18} />
                      <div className="info">
                        <span className="name">{s.name}</span>
                        <span className="status">{s.isActive ? '调度中' : '已停止'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="log-viewer-main">
                {viewingScriptId ? (
                  <div className="log-viewer-box">
                    <div className="viewer-header">
                      <h3>{scripts.find(s => s.id === viewingScriptId)?.name} 的日志</h3>
                      <button className="btn-secondary btn-sm" onClick={() => handleClearLogs(viewingScriptId)}>清空历史</button>
                    </div>
                    <pre className="log-content-pre">
                      {selectedLogs || '正在读取...'}
                    </pre>
                  </div>
                ) : (
                  <div className="log-empty-placeholder">
                    <FileText size={48} opacity={0.2} />
                    <p>请在左侧选择一个任务查看日志</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="container" style={{ padding: '40px' }}>
            <header className="header" style={{ marginBottom: '40px' }}>
              <div className="title-section">
                <h1>System Settings</h1>
                <p>配置软件行为与偏好设置</p>
              </div>
            </header>

            <div className="settings-section">
              <div className="settings-card">
                <div className="settings-item">
                  <div className="settings-info">
                    <h3>开机自启动</h3>
                    <p>在 Mac 登录后自动在后台运行 Bolt 助手</p>
                  </div>
                  <label className="switch">
                    <input 
                      type="checkbox" 
                      checked={isLaunchAtLogin}
                      onChange={toggleLaunchAtLogin}
                    />
                    <span className="slider"></span>
                  </label>
                </div>
              </div>

              <div style={{ marginTop: '24px', opacity: 0.5, fontSize: '12px' }}>
                <p>当前应用版本: v1.0.0</p>
                <p>运行架构: x64 / macOS</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Logs Panel */}
      <AnimatePresence>
        {showLogs && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="logs-container"
            style={{ position: 'absolute', bottom: 0, left: '200px', right: 0 }}
          >
            <div className="logs-header">
              <span><Terminal size={14} /> Terminal Logs</span>
              <button 
                className="terminal-close-btn"
                onClick={() => setShowLogs(false)}
              >
                收起控制台
              </button>
            </div>
            <div className="logs-body">
              {logs.map(log => (
                <div key={log.id} className={`log-line ${log.isError ? 'error' : ''}`}>
                  <span className="timestamp">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                  {log.text}
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay">
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            className="modal"
          >
            <h2>{editingScript?.id ? '编辑脚本' : '新建脚本'}</h2>
            <form onSubmit={handleSave}>
              <div className="form-group">
                <label>脚本名称</label>
                <input 
                  autoFocus
                  value={editingScript?.name || ''} 
                  onChange={e => setEditingScript({ ...editingScript, name: e.target.value })}
                  placeholder="例如: 财务报表自动化"
                />
              </div>
              <div className="form-group">
                <label>执行命令</label>
                <textarea 
                  value={editingScript?.command || ''} 
                  onChange={e => setEditingScript({ ...editingScript, command: e.target.value })}
                  placeholder="例如: python report.py --env production"
                  rows={3}
                  className="command-textarea"
                />
              </div>
              <div className="form-group">
                <label>执行周期 (支持自然语言识别 ✨)</label>
                <div style={{ position: 'relative' }}>
                  <input 
                    placeholder="输入: 每天10点、每隔5分钟、每周三下午3点"
                    onChange={e => {
                      const cron = parseChineseToCron(e.target.value)
                      if (cron) {
                        setEditingScript({ ...editingScript, schedule: cron })
                      }
                    }}
                    className="nlp-input"
                  />
                  <div className="ai-badge">AI 识别</div>
                </div>
              </div>
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label>可视化微调</label>
                  <button 
                    type="button" 
                    className="text-link" 
                    onClick={() => setIsAdvanced(!isAdvanced)}
                  >
                    {isAdvanced ? '切换到简易模式' : '切换到高级模式'}
                  </button>
                </div>

                {!isAdvanced ? (
                  <div className="preset-container">
                    <div className="preset-tabs">
                      {['none', 'daily', 'weekly'].map(type => (
                        <div 
                          key={type}
                          className={`preset-tab ${(!editingScript?.schedule && type === 'none') || (type === 'daily' && editingScript?.schedule?.includes('* * *')) || (type === 'weekly' && !editingScript?.schedule?.includes('* * *') && editingScript?.schedule) ? 'active' : ''}`}
                          onClick={() => {
                            if (type === 'none') setEditingScript({ ...editingScript, schedule: '' })
                            else if (type === 'daily') setEditingScript({ ...editingScript, schedule: '0 10 * * *' })
                            else if (type === 'weekly') setEditingScript({ ...editingScript, schedule: '0 10 * * 1' })
                          }}
                        >
                          {type === 'none' ? '关闭定时' : type === 'daily' ? '每天' : '每周'}
                        </div>
                      ))}
                    </div>

                    {editingScript?.schedule && (
                      <div className="preset-config">
                        {editingScript.schedule.includes('10 * * *') || editingScript.schedule.includes('* *') ? (
                          <div className="time-select-grid">
                            {(editingScript.schedule.split(' ').length === 5 && !editingScript.schedule.includes('* * * *')) && (
                              <div className="config-item">
                                <label>执行时间</label>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                  <input 
                                    type="number" 
                                    min="0" max="23" 
                                    value={editingScript.schedule.split(' ')[1]} 
                                    onChange={e => {
                                      const parts = editingScript.schedule!.split(' ')
                                      parts[1] = e.target.value
                                      setEditingScript({ ...editingScript, schedule: parts.join(' ') })
                                    }}
                                  />
                                  <span>:</span>
                                  <input 
                                    type="number" 
                                    min="0" max="59" 
                                    value={editingScript.schedule.split(' ')[0]} 
                                    onChange={e => {
                                      const parts = editingScript.schedule!.split(' ')
                                      parts[0] = e.target.value
                                      setEditingScript({ ...editingScript, schedule: parts.join(' ') })
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                            {editingScript.schedule.split(' ').length === 5 && editingScript.schedule.split(' ')[4] !== '*' && (
                              <div className="config-item">
                                <label>重复日期</label>
                                <select 
                                  value={editingScript.schedule.split(' ')[4]}
                                  onChange={e => {
                                    const parts = editingScript.schedule!.split(' ')
                                    parts[4] = e.target.value
                                    setEditingScript({ ...editingScript, schedule: parts.join(' ') })
                                  }}
                                >
                                  <option value="1">每周一</option>
                                  <option value="2">每周二</option>
                                  <option value="3">每周三</option>
                                  <option value="4">每周四</option>
                                  <option value="5">每周五</option>
                                  <option value="6">每周六</option>
                                  <option value="0">每周日</option>
                                </select>
                              </div>
                            )}
                          </div>
                        ) : null}
                        <div className="cron-preview">
                          <Activity size={14} />
                          <span>
                            {editingScript.schedule === '0 * * * *' ? '每小时整点运行一次' : 
                             editingScript.schedule.split(' ')[4] === '*' ? `每天 ${editingScript.schedule.split(' ')[1].padStart(2, '0')}:${editingScript.schedule.split(' ')[0].padStart(2, '0')} 运行` :
                             `每周${['日', '一', '二', '三', '四', '五', '六'][parseInt(editingScript.schedule.split(' ')[4])]} ${editingScript.schedule.split(' ')[1].padStart(2, '0')}:${editingScript.schedule.split(' ')[0].padStart(2, '0')} 运行`
                            }
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <input 
                    value={editingScript?.schedule || ''} 
                    onChange={e => setEditingScript({ ...editingScript, schedule: e.target.value })}
                    placeholder="分 时 日 月 周 (例如: 0 10 * * *)"
                  />
                )}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowModal(false)}>取消</button>
                <button type="submit" className="btn-primary">保存配置</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  )
}

export default App
