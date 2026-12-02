import logo from '@assets/miku/logo.webp';

interface ISiteMetadataResult {
  siteTitle: string;
  siteUrl: string;
  description: string;
  logo: string;
  navLinks: {
    name: string;
    url: string;
  }[];
}

const data: ISiteMetadataResult = {
  siteTitle: 'Running Page',
  siteUrl: 'https://mikusugar.me/running_page/',
  logo,
  description: 'Personal site and blog',
  navLinks: [
    {
      name: 'Blog',
      url: 'https://mikusugar.me',
    },
    {
      name: 'About',
      url: 'https://github.com/yihong0618/running_page/blob/master/README-CN.md',
    },
  ],
};

export default data;
