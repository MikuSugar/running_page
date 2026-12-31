import logo from '@assets/miku/logo.webp';

interface ISiteMetadataResult {
  siteUrl: string;
  description: string;
  logo: string;
  navLinks: {
    name: string;
    url: string;
  }[];
}

const basePath = import.meta.env.BASE_URL;

const data: ISiteMetadataResult = {
  siteUrl: 'https://mikusugar.me/running_page/',
  logo,
  description: '未来运动志，记录 MikuSugar 的日常运动、山河足迹与历年变化。',
  navLinks: [
    {
      name: 'Summary',
      url: `${basePath}summary`,
    },
    {
      name: 'Blog',
      url: 'https://mikusugar.me',
    },
  ],
};

export default data;
