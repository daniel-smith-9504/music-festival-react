import './Footer.css';

const Footer = () => {
  return (
    <footer className="footer">
      <a
        href="https://github.com/SchrodingerFish/music-festival-react"
        target="_blank"
        rel="noopener noreferrer"
        className="footer-link"
      >
        © 2025 音乐汇. All rights reserved.
      </a>
      <span className="footer-attribution">
        {' · '}音源数据来自{' '}
        <a
          href="https://music.gdstudio.xyz"
          target="_blank"
          rel="noopener noreferrer"
          className="footer-link"
        >
          GD音乐台(music.gdstudio.xyz)
        </a>
        （CC BY-NC 4.0，仅供学习）
      </span>
    </footer>
  );
};

export default Footer;
