import React, { useContext, useState, useEffect } from "react";
import { Search, Eye } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { NavCollapse } from "../../../App";
import { ApiError } from "../../../api/Api";
import { getAllCounts } from "../../../api/Admin/Dashboard";
import type { DashboardCounts } from "../../../api/Admin/Dashboard";
import { useAdmin } from "../../../utils/AdminContext";

interface DashboardItem {
  id: string;
  name: string;
  icon: React.ReactNode;
  path: string;
  count: number | undefined;
  color: string;
}

const Dashboard: React.FC = () => {
  const [count, setCount] = useState<DashboardCounts | null>(null);

  //? Same rule as SideNavBar: the "Admins" card is only shown to a logged-in super admin
  const { admin } = useAdmin();
  const isSuperAdmin = admin?.role === "superadmin";

  useEffect(() => {
    const fetchCounts = async () => {
      try {
        const response = await getAllCounts();
        setCount(response.data);
      } catch (error) {
        if (!(error instanceof ApiError)) {
          toast.error("Failed to fetch dashboard counts", {
            position: "top-right",
            autoClose: 3000,
          });
        }
      }
    };
    void fetchCounts();
  }, []);

  const dashboardItems: DashboardItem[] = [
    {
      id: "analysis-results",
      name: "Analysis Results",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="lucide lucide-search-check-icon lucide-search-check"
        >
          <path d="m8 11 2 2 4-4" />
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
      ),
      path: "/admin/analysis-results",
      count: count?.detection_results,
      color: "bg-orange-800",
    },
    {
      id: "users",
      name: "Users",
      icon: (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="lucide lucide-contact-round-icon lucide-contact-round"
        >
          <path d="M16 2v2" />
          <path d="M17.915 22a6 6 0 0 0-12 0" />
          <path d="M8 2v2" />
          <circle cx="12" cy="12" r="4" />
          <rect x="3" y="4" width="18" height="18" rx="2" />
        </svg>
      ),
      path: "/admin/users",
      count: count?.user,
      color: "bg-green-800",
    },
    //? only super admins can see the following section
    // ...(isSuperAdmin
    //   ? [
    //       {
    //         id: "admins",
    //         name: "Admins",
    //         icon: (
    //           <svg
    //             xmlns="http://www.w3.org/2000/svg"
    //             width="24"
    //             height="24"
    //             viewBox="0 0 24 24"
    //             fill="none"
    //             stroke="currentColor"
    //             strokeWidth="2"
    //             strokeLinecap="round"
    //             strokeLinejoin="round"
    //             className="lucide lucide-user-cog-icon lucide-user-cog"
    //           >
    //             <path d="M10 15H6a4 4 0 0 0-4 4v2" />
    //             <path d="m14.305 16.53.923-.382" />
    //             <path d="m15.228 13.852-.923-.383" />
    //             <path d="m16.852 12.228-.383-.923" />
    //             <path d="m16.852 17.772-.383.924" />
    //             <path d="m19.148 12.228.383-.923" />
    //             <path d="m19.53 18.696-.382-.924" />
    //             <path d="m20.772 13.852.924-.383" />
    //             <path d="m20.772 16.148.924.383" />
    //             <circle cx="18" cy="15" r="3" />
    //             <circle cx="9" cy="7" r="4" />
    //           </svg>
    //         ),
    //         path: "/admin/admins",
    //         count: count?.admin,
    //         color: "bg-purple-800",
    //       }
    //     ]
    //   : []),
  ];

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory] = useState("all");

  //? stores the filtered dashboard items based on search term and selected category
  const filteredItems = dashboardItems.filter((item) => {
    const matchesSearch = item.name
      .toLowerCase()
      .includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === "all";
    return matchesSearch && matchesCategory;
  });

  const { isCollapsed } = useContext(NavCollapse);
  return (
    <div
      className={` min-h-screen bg-black p-4 md:p-6 lg:p-8 ${isCollapsed ? "lg:ml-20 " : "lg:ml-64"} transiction-all duration-300`}
    >
      {/* Header */}
      <div className="mb-8 compact:pr-12">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            {/* <h1 className="lg:text-4xl text-2xl font-bold text-white lg:mb-8 mb-6">
              Damage Assesment
            </h1> */}
            <h1 className="lg:text-3xl text-lg font-bold text-white">
              Dashboard Overview
            </h1>
          </div>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="mb-6 flex justify-center md:justify-end ">
        <div className="flex flex-col md:flex-row gap-4 compact:w-full">
          <div className="flex-1 ">
            <div className="relative ">
              <Search
                className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-200"
                size={20}
              />
              <input
                type="text"
                placeholder="Search sections..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="xl:w-[30rem] lg:w-[27rem] md:w-[24rem] bg-gray-700 placeholder:text-gray-200 w-[20rem] pl-10 pr-4 py-2 rounded-lg focus:ring-2 focus:ring-gray-400 focus:border-transparent focus:outline-none compact:w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Dashboard Items Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {filteredItems.map((item) => (
          <div
            key={item.id}
            className="bg-gray-900 rounded-xl shadow-sm border border-gray-800 overflow-hidden hover:shadow-md transition-shadow"
          >
            {/* Card Header */}
            <div className="p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`p-3 ${item.color} rounded-lg`}>
                    {item.icon}
                  </div>
                  <div>
                    <h3 className="font-semibold text-white">{item.name}</h3>
                  </div>
                </div>
              </div>

              {/* Count and Growth */}
              <div className="mt-6 flex items-center justify-between">
                <div>
                  <p className="text-4xl font-bold text-white">
                    {item.count === undefined
                      ? "-"
                      : item.count.toLocaleString()}
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    Total {item.name}
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="mt-6 flex gap-2">
                <Link to={item.path} className="flex-1">
                  <button className="flex-1 flex items-center justify-center w-full gap-2 px-3 py-2 bg-gray-800 text-gray-100 rounded-lg hover:bg-gray-700 transition-colors">
                    <Eye size={16} />
                    View
                  </button>
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 && (
        <div className="text-center py-12 ">
          <div className="mx-auto w-24 h-24 bg-gray-800 rounded-full flex items-center justify-center mb-4">
            <Search className="text-gray-400" size={32} />
          </div>
          <h3 className="text-lg font-medium text-white mb-2">
            No sections found
          </h3>
          <p className="text-gray-400">
            Try adjusting your search or filter to find what you're looking for.
          </p>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
