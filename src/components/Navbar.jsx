import { useState, useEffect } from 'react';
import './Navbar.css';

// GD音乐台当前开放：netease、joox、bilibili（官方动态调整）
// 额外免费音源：Audius（独立音乐完整播放）、iTunes（30秒官方试听）
const musicSources = [
  { value: 'netease', label: '网易云音乐', short: '网易' },
  { value: 'joox', label: 'JOOX', short: 'JOOX' },
  { value: 'bilibili', label: '哔哩哔哩', short: 'B站' },
  { value: 'audius', label: 'Audius 独立音乐', short: 'Audius' },
  { value: 'itunes', label: 'iTunes 试听', short: 'iTunes' },
];

const Navbar = ({ onSearch, onViewChange, currentView, onThemeClick }) => {
  const [keyword, setKeyword] = useState('');
  const [source, setSource] = useState('netease');
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);

  // 监听窗口大小变化
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    if (keyword.trim()) {
      onSearch(keyword.trim(), source);
    }
  };

  return (
    <nav className="navbar">
      <div className="nav-container">
        <div className="logo" onClick={() => onViewChange('search')}>
          <i className="fas fa-music"></i>
          <span>音乐汇</span>
        </div>

        <form className="search-container" onSubmit={handleSearch}>
          <div className="search-wrapper">
            <input
              type="text"
              className="search-input"
              placeholder="搜索音乐、歌手、专辑..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <select
              className="source-select"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              {musicSources.map(s => (
                <option key={s.value} value={s.value}>
                  {isMobile ? s.short : s.label}
                </option>
              ))}
            </select>
            <button type="submit" className="search-btn">
              <i className="fas fa-search"></i>
            </button>
          </div>
        </form>

        <div className="nav-menu">
          <button
            className={`nav-btn ${currentView === 'favorites' ? 'active' : ''}`}
            onClick={() => onViewChange('favorites')}
            title="我的收藏"
          >
            <i className="fas fa-heart"></i>
          </button>
          <button
            className={`nav-btn ${currentView === 'playlists' ? 'active' : ''}`}
            onClick={() => onViewChange('playlists')}
            title="收藏列表"
          >
            <i className="fas fa-list"></i>
          </button>
          <button
            className={`nav-btn ${currentView === 'recent' ? 'active' : ''}`}
            onClick={() => onViewChange('recent')}
            title="最近播放"
          >
            <i className="fas fa-history"></i>
          </button>
          <button
            className="nav-btn"
            onClick={onThemeClick}
            title="切换主题"
          >
            <i className="fas fa-palette"></i>
          </button>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
