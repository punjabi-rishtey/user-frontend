import { useState, useEffect } from "react";
import { apiUrl } from "../config/constants";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
// import logoSrc from "../assets/logo.png";
import profileIcon from "../assets/profile.png";
import Footer from "./Footer";
import Header from "./Header";
// import ProfileSlider from "./ProfileSlider";
import { motion } from "framer-motion";
import PropTypes from "prop-types";
import { authApi, isSessionExpiryError } from "../config/authClient";
import {
  classifyFindPartnerForbidden,
  FIND_PARTNER_ACCESS,
} from "../utils/findPartnerAccess";

const resolveManglikFilterFromUrl = (value) => {
  if (!value) return "";
  if (value === "true") return "manglik";
  if (value === "false") return "non_manglik";
  return value;
};

const FindPartner = () => {
  const [filters, setFilters] = useState({
    manglik: "",
    maritalStatus: "",
    nriStatus: "",
    occupation: "",
    ageMin: "",
    ageMax: "",
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user, refreshUser, isAuthReady } = useAuth();
  const [showFilters, setShowFilters] = useState(false);
  const [currentUserGender, setCurrentUserGender] = useState(null);
  const [userRefreshState, setUserRefreshState] = useState("idle");
  const [partnerAccess, setPartnerAccess] = useState("pending");
  const [accessMessage, setAccessMessage] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [profilesPerPage] = useState(10);
  const [sortOption, setSortOption] = useState("newest");

  // Helper to get query parameters from URL
  const getQueryParams = () => {
    const params = new URLSearchParams(location.search);
    return {
      page: parseInt(params.get("page")) || 1,
      search: params.get("search") || "",
      manglik: resolveManglikFilterFromUrl(params.get("manglik") || ""),
      maritalStatus: params.get("maritalStatus") || "",
      nriStatus: params.get("nriStatus") || "",
      occupation: params.get("occupation") || "",
      ageMin: params.get("ageMin") || "",
      ageMax: params.get("ageMax") || "",
      sort: params.get("sort") || "newest",
    };
  };

  // Initialize state from URL query parameters
  useEffect(() => {
    const queryParams = getQueryParams();
    setCurrentPage(queryParams.page);
    setSearchTerm(queryParams.search);
    setFilters({
      manglik: queryParams.manglik,
      maritalStatus: queryParams.maritalStatus,
      nriStatus: queryParams.nriStatus,
      occupation: queryParams.occupation,
      ageMin: queryParams.ageMin,
      ageMax: queryParams.ageMax,
    });
    setSortOption(queryParams.sort);
  }, [location.search]);

  // Update URL with push to create new history entry
  const updateQueryParams = (newPage) => {
    const params = new URLSearchParams({
      page: newPage || currentPage,
      search: searchTerm,
      manglik: filters.manglik,
      maritalStatus: filters.maritalStatus,
      nriStatus: filters.nriStatus,
      occupation: filters.occupation,
      ageMin: filters.ageMin,
      ageMax: filters.ageMax,
      sort: sortOption,
    });
    navigate(`${location.pathname}?${params.toString()}`, { replace: false }); // Use push instead of replace
  };

  // Handle popstate for back/forward button navigation
  useEffect(() => {
    const handlePopstate = () => {
      const queryParams = getQueryParams();
      console.log("Popstate event: Setting currentPage to", queryParams.page);
      setCurrentPage(queryParams.page);
      setSearchTerm(queryParams.search);
      setFilters({
        manglik: queryParams.manglik,
        maritalStatus: queryParams.maritalStatus,
        nriStatus: queryParams.nriStatus,
        occupation: queryParams.occupation,
        ageMin: queryParams.ageMin,
        ageMax: queryParams.ageMax,
      });
      setSortOption(queryParams.sort);
    };

    window.addEventListener("popstate", handlePopstate);
    return () => window.removeEventListener("popstate", handlePopstate);
  }, []);

  // Update URL when state changes (except for initial load or popstate)
  useEffect(() => {
    updateQueryParams();
  }, [currentPage, searchTerm, filters, sortOption]);

  // Refresh user from server once per mount / auth change before any access gate
  useEffect(() => {
    if (!isAuthReady) {
      return;
    }

    if (!isAuthenticated) {
      setUserRefreshState("done");
      return;
    }

    let cancelled = false;
    setUserRefreshState("loading");

    (async () => {
      await refreshUser();
      if (!cancelled) {
        setUserRefreshState("done");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthReady, isAuthenticated, refreshUser]);

  // Update currentUserGender when user changes
  useEffect(() => {
    if (user && user.gender) {
      setCurrentUserGender(user.gender.toLowerCase());
      console.log("Current user gender set to:", user.gender.toLowerCase());
    }
  }, [user]);

  // Redirect if not authenticated
  useEffect(() => {
    if (isAuthReady && !isAuthenticated) {
      navigate("/login", { replace: true });
    }
  }, [isAuthenticated, isAuthReady, navigate]);

  // Drive Find Partner access from find-my-partner (after fresh user is loaded)
  useEffect(() => {
    if (!isAuthenticated || userRefreshState !== "done") {
      return;
    }

    let cancelled = false;

    const checkPartnerAccess = async () => {
      setPartnerAccess("checking");
      setAccessMessage(null);
      setError(null);

      try {
        await authApi.get(apiUrl("/api/users/find-my-partner"));
        if (cancelled) return;
        setPartnerAccess(FIND_PARTNER_ACCESS.ALLOWED);
        fetchUsers();
      } catch (err) {
        if (cancelled) return;

        console.error("Error checking find-my-partner access:", err);
        if (isSessionExpiryError(err)) {
          return;
        }

        if (err.response?.status === 403) {
          const kind = classifyFindPartnerForbidden(err.response?.data);
          setPartnerAccess(kind);
          setAccessMessage(
            err.response?.data?.error ||
              "You do not have access to partner search."
          );
        } else {
          setPartnerAccess(FIND_PARTNER_ACCESS.ERROR);
          setError(
            err.response?.data?.error ||
              "Failed to check access. Please try again later."
          );
        }
        setLoading(false);
      }
    };

    checkPartnerAccess();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, userRefreshState]);

  // Fetch users from API
  const fetchUsers = async () => {
    setLoading(true);
    try {
      const response = await authApi.get(apiUrl("/api/users/all-basic"));
      if (Array.isArray(response.data)) {
        console.log(response.data);
        setUsers(response.data);
      } else if (response.data && Array.isArray(response.data.users)) {
        setUsers(response.data.users);
      } else {
        console.warn(
          "API response data is not in expected format:",
          response.data
        );
        setUsers([]);
      }
      setError(null);
    } catch (err) {
      if (isSessionExpiryError(err)) {
        return;
      }

      console.error("Error fetching users:", err);
      setError(
        err.response?.data?.error ||
          "Failed to load users. Please try again later."
      );
    } finally {
      setLoading(false);
    }
  };

  // Handle input changes
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFilters({
      ...filters,
      [name]: value,
    });
    setCurrentPage(1); // Reset to page 1 on filter change
  };

  // Handle sort option change
  const handleSortChange = (e) => {
    setSortOption(e.target.value);
    setCurrentPage(1); // Reset to page 1 on sort change
  };

  const handleClearFilters = () => {
    setFilters({
      manglik: "",
      maritalStatus: "",
      nriStatus: "",
      occupation: "",
      ageMin: "",
      ageMax: "",
    });
    setSearchTerm("");
    setSortOption("newest");
    setCurrentPage(1);
  };

  const handleSearchChange = (e) => {
    setSearchTerm(e.target.value);
    setCurrentPage(1); // Reset to page 1 on search change
  };

  const handleProfileClick = (profile) => {
    console.log(profile, profile.user, profile._id);
    navigate(`/profile/${profile.user || profile._id}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Normalize marital status
  const normalizeMaritalStatus = (status) => {
    if (!status) return "";

    const statusMap = {
      never_married: "Never Married",
      divorced: "Divorced",
      widow_widower: "Widowed",
      separated: "Separated",
      single: "Never Married",
      unmarried: "Never Married",
      maried: "Never Married",
      married: "Never Married",
    };

    const lowerCaseStatus = status.toLowerCase();
    if (statusMap[lowerCaseStatus]) {
      return statusMap[lowerCaseStatus];
    }

    if (status.includes("_")) {
      return status
        .split("_")
        .map(
          (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        )
        .join(" ");
    }

    return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
  };

  // Get opposite gender
  const getOppositeGender = () => {
    if (!currentUserGender) return null;
    return currentUserGender === "male" ? "female" : "male";
  };

  const normalizeManglikValue = (value) => {
    if (value === true || value === "true" || value === "manglik") {
      return "manglik";
    }
    if (value === false || value === "false" || value === "non_manglik") {
      return "non_manglik";
    }
    if (
      value === "partial_manglik" ||
      value === "partial_mangalik" ||
      value === "partial"
    ) {
      return "partial_manglik";
    }
    return "";
  };

  // Filter users
  const filteredData = Array.isArray(users)
    ? users.filter((item) => {
        if (!item) return false;

        // Active members can discover approved and expired opposite-gender profiles.
        if (!["Approved", "Expired"].includes(item.status))
          return false;

        const normalizedMaritalStatus = normalizeMaritalStatus(
          item.marital_status
        );
        const profileManglik = normalizeManglikValue(
          item.manglik ?? item.mangalik
        );
        const filterManglik = resolveManglikFilterFromUrl(filters.manglik);
        const oppositeGender = getOppositeGender();
        const age = parseInt(item.age);
        const isNRI =
          item.nri_status === true ||
          item.nri_status === "true" ||
          item.nri_status === "yes";
        const userOccupation = item.occupation || "";

        if (oppositeGender && item.gender?.toLowerCase() !== oppositeGender) {
          return false;
        }

        if (filters.ageMin && !isNaN(age) && age < parseInt(filters.ageMin)) {
          return false;
        }

        if (filters.ageMax && !isNaN(age) && age > parseInt(filters.ageMax)) {
          return false;
        }

        return (
          (filterManglik === "" || profileManglik === filterManglik) &&
          (filters.maritalStatus === "" ||
            normalizedMaritalStatus === filters.maritalStatus) &&
          (filters.nriStatus === "" ||
            (filters.nriStatus === "true" && isNRI) ||
            (filters.nriStatus === "false" && !isNRI)) &&
          (filters.occupation === "" ||
            userOccupation === filters.occupation) &&
          (searchTerm === "" ||
            item.name?.toLowerCase().includes(searchTerm.toLowerCase()))
        );
      })
    : [];

  // Sort filtered data
  const sortedFilteredData = [...filteredData].sort((a, b) => {
    if (sortOption === "newest") {
      const dateA = a.metadata?.register_date
        ? new Date(a.metadata.register_date)
        : new Date(0);
      const dateB = b.metadata?.register_date
        ? new Date(b.metadata.register_date)
        : new Date(0);
      return dateB - dateA; // Newest first
    } else if (sortOption === "alphabetical-asc") {
      return a.name?.toLowerCase().localeCompare(b.name?.toLowerCase());
    } else if (sortOption === "alphabetical-desc") {
      return b.name?.toLowerCase().localeCompare(a.name?.toLowerCase());
    }
    return 0;
  });

  // Pagination
  const indexOfLastProfile = currentPage * profilesPerPage;
  const indexOfFirstProfile = indexOfLastProfile - profilesPerPage;
  const currentProfiles = sortedFilteredData.slice(
    indexOfFirstProfile,
    indexOfLastProfile
  );

  const paginate = (pageNumber) => {
    setCurrentPage(pageNumber);
    updateQueryParams(pageNumber); // Explicitly update URL with new page
  };

  // Extract unique values for filters (unused helper removed)

  // Format options
  const formatOption = (option) => {
    if (option === undefined || option === null) return "";
    const optionStr = String(option);
    return optionStr
      .replace(/_/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  };

  // Card variants for animation
  const cardVariants = {
    initial: { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    hover: {
      scale: 1.05,
      backgroundColor: "#E5D3C8",
      transition: { duration: 0.3 },
    },
  };

  // Predefined filter options
  const predefinedOptions = {
    manglik: ["manglik", "partial_manglik", "non_manglik"],
    nriStatus: ["true", "false"],
    maritalStatus: ["Never Married", "Divorced", "Widowed", "Separated"],
  };

  const filterOptions = [
    {
      label: "Occupation",
      name: "occupation",
      options: [
        { value: "", label: "Any" },
        { value: "Private Job", label: "Private Job" },
        { value: "Government Job", label: "Government Job" },
        { value: "Business Owner", label: "Business Owner" },
      ],
    },
    {
      label: "NRI Status",
      name: "nriStatus",
      options: [
        { value: "", label: "Any" },
        { value: "false", label: "Indian" },
        { value: "true", label: "NRI" },
      ],
    },
    {
      label: "Marital Status / History",
      name: "maritalStatus",
      options: predefinedOptions.maritalStatus,
    },
    {
      label: "Manglik",
      name: "manglik",
      options: [
        { value: "", label: "Any" },
        { value: "manglik", label: "Manglik" },
        { value: "partial_manglik", label: "Partial Manglik" },
        { value: "non_manglik", label: "Non Manglik" },
      ],
    },
  ];

  // Pagination component
  const Pagination = ({
    profilesPerPage,
    totalProfiles,
    currentPage,
    paginate,
  }) => {
    const pageNumbers = [];
    for (let i = 1; i <= Math.ceil(totalProfiles / profilesPerPage); i++) {
      pageNumbers.push(i);
    }

    let displayedPageNumbers = [];
    const totalPages = pageNumbers.length;

    if (totalPages <= 5) {
      displayedPageNumbers = pageNumbers;
    } else {
      displayedPageNumbers.push(currentPage);
      for (let i = 1; i <= 2; i++) {
        if (currentPage - i > 0) {
          displayedPageNumbers.unshift(currentPage - i);
        }
      }
      for (let i = 1; i <= 2; i++) {
        if (currentPage + i <= totalPages) {
          displayedPageNumbers.push(currentPage + i);
        }
      }
      while (displayedPageNumbers.length < 5 && displayedPageNumbers[0] > 1) {
        displayedPageNumbers.unshift(displayedPageNumbers[0] - 1);
      }
      while (
        displayedPageNumbers.length < 5 &&
        displayedPageNumbers[displayedPageNumbers.length - 1] < totalPages
      ) {
        displayedPageNumbers.push(
          displayedPageNumbers[displayedPageNumbers.length - 1] + 1
        );
      }
      if (displayedPageNumbers[0] > 1) {
        displayedPageNumbers = [
          1,
          "...",
          ...displayedPageNumbers.slice(displayedPageNumbers[0] === 2 ? 1 : 0),
        ];
      }
      if (displayedPageNumbers[displayedPageNumbers.length - 1] < totalPages) {
        displayedPageNumbers = [...displayedPageNumbers, "...", totalPages];
      }
    }

    return (
      <nav className="flex justify-center mt-8">
        <ul className="flex space-x-2">
          <li>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                if (currentPage > 1) {
                  paginate(currentPage - 1);
                }
              }}
              disabled={currentPage === 1}
              className={`px-3 py-2 rounded-md ${
                currentPage === 1
                  ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                  : "bg-[#4F2F1D] text-white hover:bg-[#6B4132]"
              } transition duration-300`}
            >
              «
            </button>
          </li>
          {displayedPageNumbers.map((number, index) => (
            <li key={index}>
              {number === "..." ? (
                <span className="px-3 py-2">...</span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    paginate(number);
                  }}
                  className={`px-3 py-2 rounded-md ${
                    currentPage === number
                      ? "bg-[#990000] text-white"
                      : "bg-[#F5EDE7] text-[#4F2F1D] hover:bg-[#E5D3C8]"
                  } transition duration-300`}
                >
                  {number}
                </button>
              )}
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                if (currentPage < pageNumbers.length) {
                  paginate(currentPage + 1);
                }
              }}
              disabled={
                currentPage === pageNumbers.length || pageNumbers.length === 0
              }
              className={`px-3 py-2 rounded-md ${
                currentPage === pageNumbers.length || pageNumbers.length === 0
                  ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                  : "bg-[#4F2F1D] text-white hover:bg-[#6B4132]"
              } transition duration-300`}
            >
              »
            </button>
          </li>
        </ul>
      </nav>
    );
  };

  Pagination.propTypes = {
    profilesPerPage: PropTypes.number.isRequired,
    totalProfiles: PropTypes.number.isRequired,
    currentPage: PropTypes.number.isRequired,
    paginate: PropTypes.func.isRequired,
  };

  const gatesReady =
    isAuthReady &&
    isAuthenticated &&
    userRefreshState === "done" &&
    partnerAccess !== "pending" &&
    partnerAccess !== "checking";

  // Loading until auth is ready and user has been refreshed from the server
  if (
    !isAuthReady ||
    (isAuthenticated &&
      (userRefreshState === "loading" ||
        userRefreshState === "idle" ||
        partnerAccess === "pending" ||
        partnerAccess === "checking"))
  ) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center">
          <div className="text-[#4F2F1D] text-xl">Loading profiles...</div>
        </div>
        <Footer />
      </div>
    );
  }

  if (gatesReady && partnerAccess === FIND_PARTNER_ACCESS.PROFILE_INCOMPLETE) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center">
          <div className="bg-[#F5EDE7] p-8 rounded-lg shadow-lg max-w-md w-full mx-4">
            <h2
              className="text-2xl mb-4 text-[#4F2F1D] text-center"
              style={{
                fontFamily: "'Tiempos Headline', serif",
                fontWeight: 400,
              }}
            >
              Profile Incomplete
            </h2>
            <p
              className="text-[#6B4132] mb-6 text-center"
              style={{
                fontFamily: "'Modern Era', sans-serif",
                fontWeight: 400,
              }}
            >
              {accessMessage ||
                "Your profile must be at least 70% complete to access the partner search feature."}
            </p>
            <div className="flex justify-center">
              <button
                onClick={() => navigate("/profilepage")}
                className="bg-[#990000] hover:bg-[#800000] text-white font-bold py-2 px-6 rounded-lg transition duration-300"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                Complete Your Profile
              </button>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (gatesReady && partnerAccess === FIND_PARTNER_ACCESS.EXPIRED) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center h-[50vh]">
          <div className="bg-[#F5EDE7] p-8 rounded-lg shadow-lg max-w-md w-full mx-4">
            <h2
              className="text-2xl mb-4 text-[#4F2F1D] text-center"
              style={{
                fontFamily: "'Tiempos Headline', serif",
                fontWeight: 400,
              }}
            >
              Your subscription has expired
            </h2>
            {accessMessage ? (
              <p
                className="text-[#6B4132] mb-6 text-center"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                {accessMessage}
              </p>
            ) : null}
            <div className="flex justify-center">
              <button
                onClick={() => navigate("/membership")}
                className="bg-[#990000] hover:bg-[#800000] text-white font-bold py-2 px-6 rounded-lg transition duration-300"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                Renew Membership
              </button>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (gatesReady && partnerAccess === FIND_PARTNER_ACCESS.NOT_APPROVED) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center h-[50vh]">
          <div className="bg-[#F5EDE7] p-8 rounded-lg shadow-lg max-w-md w-full mx-4">
            <h2
              className="text-2xl mb-4 text-[#4F2F1D] text-center"
              style={{
                fontFamily: "'Tiempos Headline', serif",
                fontWeight: 400,
              }}
            >
              You don&apos;t have any active membership
            </h2>
            {accessMessage ? (
              <p
                className="text-[#6B4132] mb-6 text-center"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                {accessMessage}
              </p>
            ) : null}
            <div className="flex justify-center">
              <button
                onClick={() => navigate("/membership")}
                className="bg-[#990000] hover:bg-[#800000] text-white font-bold py-2 px-6 rounded-lg transition duration-300"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                Buy Membership
              </button>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (gatesReady && partnerAccess === FIND_PARTNER_ACCESS.ERROR) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center">
          <div className="text-[#990000] text-xl">
            {error ||
              accessMessage ||
              "You do not have access to partner search."}
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (gatesReady && partnerAccess !== FIND_PARTNER_ACCESS.ALLOWED) {
    return null;
  }

  if (loading) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center">
          <div className="text-[#4F2F1D] text-xl">Loading profiles...</div>
        </div>
        <Footer />
      </div>
    );
  }

  if (error && partnerAccess === FIND_PARTNER_ACCESS.ALLOWED) {
    return (
      <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
        <Header />
        <div className="flex-grow flex items-center justify-center">
          <div className="text-[#990000] text-xl">{error}</div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div className="bg-[#FCF9F2] min-h-screen flex flex-col">
      <Header />
      <div className="container mx-auto px-4 sm:px-8 my-4">
        <div className="flex flex-col sm:flex-row gap-4 items-center justify-center">
          <input
            type="text"
            placeholder="Search by name..."
            value={searchTerm}
            onChange={handleSearchChange}
            className="w-full sm:w-1/2 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
            style={{ fontFamily: "'Modern Era', sans-serif", fontWeight: 400 }}
          />
          <select
            value={sortOption}
            onChange={handleSortChange}
            className="w-full sm:w-1/4 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
            style={{ fontFamily: "'Modern Era', sans-serif", fontWeight: 400 }}
          >
            <option value="newest">Newest First</option>
            <option value="alphabetical-asc">Alphabetical (A-Z)</option>
            <option value="alphabetical-desc">Alphabetical (Z-A)</option>
          </select>
          <button
            className="md:hidden bg-[#4F2F1D] text-[#E5D3C8] px-4 py-2 rounded-lg"
            onClick={() => setShowFilters(!showFilters)}
          >
            {showFilters ? "Hide Filters" : "Show Filters"}
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row flex-grow">
        <div
          className={`fixed inset-0 z-50 md:hidden bg-black/20 backdrop-blur-sm transition-opacity duration-300 ${
            showFilters ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
          onClick={() => setShowFilters(false)}
        />
        <div
          className={`fixed left-0 top-0 h-full w-64 bg-gradient-to-b from-[#4F2F1D] to-[#6B4132] p-4 shadow-lg z-50 md:hidden transition-transform duration-300 overflow-y-auto ${
            showFilters ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex justify-between items-center mb-6">
            <h2
              className="text-2xl text-[#E5D3C8]"
              style={{
                fontFamily: "'Tiempos Headline', serif",
                fontWeight: 400,
              }}
            >
              Filters
            </h2>
            <button
              className="text-[#E5D3C8] p-2"
              onClick={() => setShowFilters(false)}
            >
              ✕
            </button>
          </div>
          <div className="space-y-4">
            <div className="mb-4">
              <label
                className="block text-[#E5D3C8] mb-2"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                Age Range
              </label>
              <div className="flex space-x-2">
                <input
                  type="number"
                  name="ageMin"
                  placeholder="Min"
                  value={filters.ageMin}
                  onChange={handleChange}
                  min="18"
                  max="100"
                  className="w-1/2 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                  style={{
                    fontFamily: "'Modern Era', sans-serif",
                    fontWeight: 400,
                  }}
                />
                <input
                  type="number"
                  name="ageMax"
                  placeholder="Max"
                  value={filters.ageMax}
                  onChange={handleChange}
                  min="18"
                  max="100"
                  className="w-1/2 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                  style={{
                    fontFamily: "'Modern Era', sans-serif",
                    fontWeight: 400,
                  }}
                />
              </div>
            </div>
            {filterOptions.map(({ label, name, options }, index) => (
              <div className="mb-4" key={index}>
                <label
                  className="block text-[#E5D3C8] mb-2"
                  style={{
                    fontFamily: "'Modern Era', sans-serif",
                    fontWeight: 400,
                  }}
                >
                  {label}
                </label>
                <select
                  name={name}
                  value={filters[name]}
                  onChange={handleChange}
                  className="w-full p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                  style={{
                    fontFamily: "'Modern Era', sans-serif",
                    fontWeight: 400,
                  }}
                >
                  <option value="">Select {label}</option>
                  {Array.isArray(options)
                    ? options.map((option, idx) => {
                        if (
                          option &&
                          typeof option === "object" &&
                          "value" in option
                        ) {
                          return (
                            <option key={idx} value={option.value}>
                              {option.label || formatOption(option.value)}
                            </option>
                          );
                        } else {
                          return (
                            <option key={idx} value={option}>
                              {formatOption(option)}
                            </option>
                          );
                        }
                      })
                    : null}
                </select>
              </div>
            ))}
            <button
              className="w-full bg-[#4F2F1D] hover:bg-[#6B4132] text-[#E5D3C8] font-bold py-2 px-4 rounded-lg transition duration-300 mt-4"
              style={{
                fontFamily: "'Modern Era', sans-serif",
                fontWeight: 400,
              }}
              onClick={handleClearFilters}
            >
              Clear Filters
            </button>
          </div>
        </div>
        <div className="hidden md:block w-1/4 p-6 bg-[#F5EDE7] shadow-lg md:sticky md:top-0 md:h-screen md:overflow-y-auto ml-8 rounded-lg border border-[#E5D3C8]">
          <h2
            className="text-2xl mb-6 text-[#4F2F1D]"
            style={{ fontFamily: "'Tiempos Headline', serif", fontWeight: 400 }}
          >
            Filters
          </h2>
          <div className="mb-6">
            <label
              className="block text-[#6B4132] mb-2"
              style={{
                fontFamily: "'Modern Era', sans-serif",
                fontWeight: 400,
              }}
            >
              Age Range
            </label>
            <div className="flex space-x-3 items-center">
              <input
                type="number"
                name="ageMin"
                placeholder="Min"
                value={filters.ageMin}
                onChange={handleChange}
                min="18"
                max="100"
                className="w-1/2 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              />
              <span className="text-[#6B4132]">to</span>
              <input
                type="number"
                name="ageMax"
                placeholder="Max"
                value={filters.ageMax}
                onChange={handleChange}
                min="18"
                max="100"
                className="w-1/2 p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              />
            </div>
          </div>
          {filterOptions.map(({ label, name, options }, index) => (
            <div className="mb-4" key={index}>
              <label
                className="block text-[#6B4132] mb-2"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                {label}
              </label>
              <select
                name={name}
                value={filters[name]}
                onChange={handleChange}
                className="w-full p-3 border border-[#E5D3C8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F2F1D] bg-white"
                style={{
                  fontFamily: "'Modern Era', sans-serif",
                  fontWeight: 400,
                }}
              >
                <option value="">Any {label}</option>
                {Array.isArray(options)
                  ? options.map((option, idx) => {
                      if (
                        option &&
                        typeof option === "object" &&
                        "value" in option
                      ) {
                        return (
                          <option key={idx} value={option.value}>
                            {option.label || formatOption(option.value)}
                          </option>
                        );
                      } else {
                        return (
                          <option key={idx} value={option}>
                            {formatOption(option)}
                          </option>
                        );
                      }
                    })
                  : null}
              </select>
            </div>
          ))}
          <button
            className="bg-[#990000] hover:bg-[#800000] text-white font-bold py-2 px-4 rounded-lg transition duration-300"
            style={{ fontFamily: "'Modern Era', sans-serif", fontWeight: 400 }}
            onClick={handleClearFilters}
          >
            Clear Filters
          </button>
        </div>
        <div className="w-full md:w-3/4 p-4 sm:p-8">
          <div className="mb-4 text-[#4F2F1D]">
            <p>
              Showing {currentProfiles.length} of {sortedFilteredData.length}{" "}
              profiles
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
            {sortedFilteredData.length === 0 ? (
              <div className="col-span-2 text-center py-8 text-[#4F2F1D]">
                No profiles match your search criteria.
              </div>
            ) : (
              currentProfiles.map((item) => (
                <motion.div
                  key={item._id}
                  variants={cardVariants}
                  initial="initial"
                  animate="animate"
                  whileHover="hover"
                  className="bg-[#F5EDE7] p-4 sm:p-6 rounded-lg shadow-lg cursor-pointer border border-[#E5D3C8]"
                  onClick={() => handleProfileClick(item)}
                >
                  <div className="flex items-center flex-col sm:flex-row">
                    <img
                      src={item.profile_picture || profileIcon}
                      alt={item.name}
                      className="w-28 h-28 sm:w-32 sm:h-36 rounded-md mb-4 sm:mb-0 sm:mr-6 object-cover object-top"
                    />
                    <div className="text-center sm:text-left">
                      <h3
                        className="text-lg sm:text-xl mb-2 text-[#4F2F1D]"
                        style={{
                          fontFamily: "'Tiempos Headline', serif",
                          fontWeight: 400,
                        }}
                      >
                        {item.name}
                      </h3>
                      <p
                        className="text-sm sm:text-base text-[#6B4132] mb-1"
                        style={{
                          fontFamily: "'Modern Era', sans-serif",
                          fontWeight: 400,
                        }}
                      >
                        <strong>Age:</strong> {item.age || "Not specified"}
                      </p>
                      <p
                        className="text-sm sm:text-base text-[#6B4132] mb-1"
                        style={{
                          fontFamily: "'Modern Era', sans-serif",
                          fontWeight: 400,
                        }}
                      >
                        <strong>Occupation:</strong>{" "}
                        {formatOption(item.occupation) || "Not specified"}
                      </p>
                      <p
                        className="text-sm sm:text-base text-[#6B4132] mb-1"
                        style={{
                          fontFamily: "'Modern Era', sans-serif",
                          fontWeight: 400,
                        }}
                      >
                        <strong>Location:</strong>{" "}
                        {item.city?.trim() || "Not Specified"}
                      </p>
                      <p
                        className="text-sm sm:text-base text-[#6B4132] mb-1"
                        style={{
                          fontFamily: "'Modern Era', sans-serif",
                          fontWeight: 400,
                        }}
                      >
                        <strong>Marital Status:</strong>{" "}
                        {normalizeMaritalStatus(item.marital_status) ||
                          "Not specified"}
                      </p>
                    </div>
                  </div>
                </motion.div>
              ))
            )}
          </div>
          {sortedFilteredData.length > 0 && (
            <Pagination
              profilesPerPage={profilesPerPage}
              totalProfiles={sortedFilteredData.length}
              currentPage={currentPage}
              paginate={paginate}
            />
          )}
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default FindPartner;
