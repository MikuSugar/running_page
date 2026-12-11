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
  description: 'MikuSugar 的个人运动日记',
  navLinks: [
    {
      name: 'Summary',
      url: `${basePath}summary`,
    },
    {
      name: 'Blog',
      url: 'https://mikusugar.me',
    },
    {
      name: 'About',
      url: `${basePath}about`,
    },
  ],
};

export default data;
